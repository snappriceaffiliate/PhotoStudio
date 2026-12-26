"""The HQ copy of each photo: uploading, checking, viewing, Drive import and clean-up."""

import io
from datetime import timedelta

import pytest
from django.utils import timezone
from PIL import Image

from apps.core import storage, tenancy
from apps.events.models import Event
from apps.photos import drive, tasks
from apps.photos.models import DriveImport, Photo

from .test_clients import outbox, photo_ids, shared  # noqa: F401 - shared fixtures
from .test_drive_import import FOLDER, drive_files, noisy_jpeg, stored  # noqa: F401
from .test_uploads import fake_storage, start_upload, studio_a, upload_and_confirm  # noqa: F401

pytestmark = pytest.mark.django_db


def ready_photo(api, studio_a, fake_storage, path="a.jpg"):  # noqa: F811
    upload, registered = start_upload(api, studio_a["event"], [path])
    photo_id = registered.json()["files"][0]["id"]
    upload_and_confirm(api, fake_storage, upload, [photo_id])
    return upload, photo_id


def send_hq(api, fake_storage, upload, photo_id, size=350_000):  # noqa: F811
    urls = api.json("post", f"/api/v1/uploads/{upload}/hq-urls", {"photo_ids": [photo_id]}).json()
    with tenancy.bypass_rls():
        photo = Photo.objects.get(pk=photo_id)
    if size is not None:
        fake_storage["objects"][photo.incoming_hq_key()] = size
    done = api.json("post", f"/api/v1/uploads/{upload}/hq-confirm", {"photo_ids": [photo_id]})
    return urls["urls"], done.json()["accepted"]


def get_photo(photo_id):
    with tenancy.bypass_rls():
        return Photo.objects.get(pk=photo_id)


class TestUpload:
    def test_an_hq_copy_is_stored_beside_the_small_image(self, api, studio_a, fake_storage):  # noqa: F811
        upload, photo_id = ready_photo(api, studio_a, fake_storage)
        urls, accepted = send_hq(api, fake_storage, upload, photo_id)
        assert "/hq.webp?" in urls[0]["url"] and accepted == [photo_id]
        photo = get_photo(photo_id)
        assert (photo.hq_key, photo.hq_bytes) == (photo.final_hq_key(), 350_000)
        assert photo.preview_key == photo.final_key()
        listed = api.json("get", f"/api/v1/events/{studio_a['event'].pk}/photos").json()
        assert listed["results"][0]["has_hq"] is True
        event = api.json("get", f"/api/v1/events/{studio_a['event'].pk}").json()
        assert (event["photo_count"], event["hq_count"]) == (1, 1)
        assert "/hq.webp?" in api.json("get", f"/api/v1/photos/{photo_id}/hq").json()["url"]

    @pytest.mark.parametrize("size", [400 * 1024 + 1, None])
    def test_a_refused_copy_leaves_the_photo_usable(self, api, studio_a, fake_storage, size):  # noqa: F811
        upload, photo_id = ready_photo(api, studio_a, fake_storage)
        _, accepted = send_hq(api, fake_storage, upload, photo_id, size=size)
        photo = get_photo(photo_id)
        assert accepted == [] and photo.status == Photo.Status.READY and photo.hq_key == ""
        assert api.json("get", f"/api/v1/photos/{photo_id}/hq").status_code == 404

    def test_a_file_that_is_not_webp_is_refused(self, api, studio_a, fake_storage, monkeypatch):  # noqa: F811
        upload, photo_id = ready_photo(api, studio_a, fake_storage)
        monkeypatch.setattr(storage, "read_prefix", lambda key: b"<html>......")
        assert send_hq(api, fake_storage, upload, photo_id)[1] == []

    def test_choosing_the_folder_again_adds_a_missing_copy(self, api, studio_a, fake_storage):  # noqa: F811
        _, photo_id = ready_photo(api, studio_a, fake_storage)
        again, registered = start_upload(api, studio_a["event"], ["a.jpg"])
        entry = registered.json()["files"][0]
        assert (entry["status"], entry["has_hq"]) == ("ready", False)
        assert send_hq(api, fake_storage, again, photo_id)[1] == [photo_id]
        # Once it is there, no new upload URL is given out.
        body = {"photo_ids": [photo_id]}
        assert api.json("post", f"/api/v1/uploads/{again}/hq-urls", body).json()["urls"] == []

    def test_another_studio_gets_nothing(self, api, studio_a, fake_storage, make_studio):  # noqa: F811
        upload, photo_id = ready_photo(api, studio_a, fake_storage)
        send_hq(api, fake_storage, upload, photo_id)
        _, other = make_studio("beta")
        api.json("post", "/api/v1/auth/logout")
        api.json(
            "post",
            "/api/v1/auth/login",
            {"email": other.email, "password": "a-strong-test-pass-91"},
        )
        assert api.json("get", f"/api/v1/photos/{photo_id}/hq").status_code == 404
        body = {"photo_ids": [photo_id]}
        assert api.json("post", f"/api/v1/uploads/{upload}/hq-urls", body).status_code == 404


class TestClientViewing:
    def test_the_client_gets_a_fresh_link_when_opening_a_photo(self, shared):  # noqa: F811
        guest = shared["guest"]
        first, second = photo_ids(guest)[:2]
        with tenancy.bypass_rls():
            Photo.objects.filter(pk=first).update(hq_key="k/hq.webp", hq_bytes=1)
            Event.objects.filter(pk=shared["event"].pk).update(client_hd=True)
        listed = {p["id"]: p for p in guest.json("get", "/api/v1/client/photos").json()["results"]}
        assert (listed[first]["has_hq"], listed[second]["has_hq"]) == (True, False)
        assert "k/hq.webp?" in guest.json("get", f"/api/v1/client/photos/{first}/hq").json()["url"]
        assert guest.json("get", f"/api/v1/client/photos/{second}/hq").status_code == 404

    def test_normal_quality_until_the_studio_turns_hd_on(self, api, shared):  # noqa: F811
        guest, studio = shared["guest"], api
        first = photo_ids(guest)[0]
        with tenancy.bypass_rls():
            Photo.objects.filter(pk=first).update(hq_key="k/hq.webp", hq_bytes=1)
        event_url = f"/api/v1/events/{shared['event'].pk}"
        hq_url = f"/api/v1/client/photos/{first}/hq"

        def client_sees_hq():
            listed = guest.json("get", "/api/v1/client/photos").json()["results"]
            flag = next(p["has_hq"] for p in listed if p["id"] == first)
            assert guest.json("get", hq_url).status_code == (200 if flag else 404)
            return flag

        assert studio.json("get", event_url).json()["client_hd"] is False
        assert client_sees_hq() is False
        # The studio itself always sees HQ.
        assert studio.json("get", f"/api/v1/photos/{first}/hq").status_code == 200
        assert studio.json("patch", event_url, {"client_hd": True}).json()["client_hd"] is True
        assert client_sees_hq() is True
        studio.json("patch", event_url, {"client_hd": False})
        assert client_sees_hq() is False

    def test_not_for_other_events_or_logged_out_visitors(self, shared, client):  # noqa: F811
        with tenancy.bypass_rls():
            Event.objects.filter(pk=shared["event"].pk).update(client_hd=True)
            other = Event.objects.create(
                studio=shared["event"].studio, title="Other", client_hd=True
            )
            photo = Photo.objects.create(
                studio=other.studio,
                event=other,
                relative_path="x.jpg",
                original_filename="x.jpg",
                status=Photo.Status.READY,
                hq_key="k/other.webp",
            )
        url = f"/api/v1/client/photos/{photo.pk}/hq"
        assert shared["guest"].json("get", url).status_code == 404
        assert client.get(url).status_code == 403


class TestDrive:
    def test_makes_both_images(self, settings):
        data = noisy_jpeg()
        small, _, _ = drive.make_image(data, "Lens and Light")
        hq = drive.make_hq_image(data, "Lens and Light")
        assert len(small) <= settings.MAX_IMAGE_BYTES < len(hq) <= settings.MAX_HQ_BYTES
        with Image.open(io.BytesIO(hq)) as image:
            assert image.format == "WEBP" and max(image.size) >= 1400

    def test_imports_hq_and_adds_it_to_photos_already_there(self, studio_a, stored, monkeypatch):  # noqa: F811
        event = studio_a["event"]
        with tenancy.bypass_rls():
            old = Photo.objects.create(
                studio=studio_a["studio"],
                event=event,
                relative_path="old.jpg",
                original_filename="old.jpg",
                status=Photo.Status.READY,
                preview_key="old/image.webp",
            )
            job = DriveImport.objects.create(
                studio=studio_a["studio"], event=event, folder_id=FOLDER
            )
        monkeypatch.setattr(
            drive, "list_folder", lambda fid: ("W", drive_files("old.jpg", "new.jpg"))
        )
        photo = noisy_jpeg(900, 600)
        monkeypatch.setattr(drive, "source_image", lambda file: photo)
        tasks.import_drive_folder(import_id=str(job.pk))
        with tenancy.bypass_rls():
            job.refresh_from_db()
            old.refresh_from_db()
            new = Photo.objects.get(event=event, relative_path="new.jpg")
        assert (job.imported, job.skipped, job.hq_total, job.hq_added) == (1, 1, 1, 1)
        for p in (old, new):
            assert p.hq_key == p.final_hq_key() and len(stored[p.hq_key]) == p.hq_bytes
        assert old.preview_key == "old/image.webp"  # the small image is left alone

    def test_a_photo_without_an_hq_copy_is_still_imported(self, studio_a, stored, monkeypatch):  # noqa: F811
        def refuse(data, watermark=""):
            raise drive.DriveError("too big")

        with tenancy.bypass_rls():
            job = DriveImport.objects.create(
                studio=studio_a["studio"], event=studio_a["event"], folder_id=FOLDER
            )
        monkeypatch.setattr(drive, "list_folder", lambda fid: ("W", drive_files("a.jpg")))
        monkeypatch.setattr(drive, "source_image", lambda file: noisy_jpeg(600, 400))
        monkeypatch.setattr(drive, "make_hq_image", refuse)
        tasks.import_drive_folder(import_id=str(job.pk))
        with tenancy.bypass_rls():
            job.refresh_from_db()
            photo = Photo.objects.get(event=studio_a["event"])
        assert (job.imported, job.failed) == (1, 0)
        assert (photo.status, photo.hq_key) == (Photo.Status.READY, "")


class TestCleanUp:
    def test_hq_copies_go_with_the_other_images(self, studio_a, monkeypatch):  # noqa: F811
        deleted = []
        monkeypatch.setattr(storage, "delete_object", deleted.append)
        event = studio_a["event"]
        with tenancy.bypass_rls():
            photo = Photo.objects.create(
                studio=studio_a["studio"],
                event=event,
                relative_path="a.jpg",
                original_filename="a.jpg",
                status=Photo.Status.READY,
                preview_key="p",
                thumb_key="p",
                hq_key="hq",
            )
            assert photo.stored_keys() == ["p", "hq"]
            Event.objects.filter(pk=event.pk).update(
                status=Event.Status.ARCHIVED, archived_at=timezone.now() - timedelta(days=200)
            )
        assert tasks.remove_archived_images(timestamp=0) == 1
        with tenancy.bypass_rls():
            photo.refresh_from_db()
        assert deleted == ["p", "hq"] and photo.hq_key == ""
