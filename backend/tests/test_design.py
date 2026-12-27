"""Album Design: albums, saved templates and looks, sharing and the client's answer."""

import copy
import io

import pytest
from PIL import Image

from apps.clients.models import Selection
from apps.core import storage
from apps.core.tenancy import bypass_rls
from apps.design.models import AlbumDesign
from apps.events.models import Event
from apps.photos.models import Photo

from .conftest import PASSWORD

pytestmark = pytest.mark.django_db
URL = "/api/v1/designs"
STYLE = {
    "background": "#f7f4f0",
    "gap": 0.01,
    "radius": 0,
    "border": 0,
    "border_color": "#ffffff",
}


@pytest.fixture
def bucket(monkeypatch):
    objects: dict[str, bytes] = {}
    monkeypatch.setattr(storage, "put_object", lambda k, d, t: objects.__setitem__(k, d))
    monkeypatch.setattr(storage, "delete_keys", lambda ks: [objects.pop(k, None) for k in ks])
    monkeypatch.setattr(storage, "list_keys", lambda p: [k for k in objects if k.startswith(p)])
    monkeypatch.setattr(storage, "signed_download_url", lambda k: f"https://files.test/{k}")
    monkeypatch.setattr(storage, "signed_upload_url", lambda k, t: f"https://put.test/{k}")
    monkeypatch.setattr(storage, "object_size", lambda k: len(objects[k]) if k in objects else None)
    monkeypatch.setattr(storage, "read_prefix", lambda k, n=12: objects.get(k, b"")[:n])
    monkeypatch.setattr("django.db.transaction.on_commit", lambda f, **kw: f())
    return objects


def login(api, owner):
    api.json("post", "/api/v1/auth/login", {"email": owner.email, "password": PASSWORD})


@pytest.fixture
def studio(api, make_studio, bucket):
    studio, owner = make_studio("lens")
    with bypass_rls():
        event = Event.objects.create(studio=studio, title="Priya and Arun")
        photos = [
            Photo.objects.create(
                studio=studio,
                event=event,
                original_filename=f"{n}.jpg",
                relative_path=f"day/{n}.jpg",
                status="ready",
                preview_key=f"p{n}",
                thumb_key=f"p{n}",
                width=1200,
                height=800,
                sort_order=n,
            )
            for n in range(3)
        ]
        for photo in photos[:2]:
            Selection.objects.create(studio=studio, event=event, photo=photo)
    login(api, owner)
    api.event, api.photos = event, photos
    return api


def page(photo, **extra):
    return {
        "id": "a1",
        "slots": [{"x": 0, "y": 0, "w": 0.5, "h": 1}],
        "photos": [{"id": str(photo.pk), "look": {"exposure": 10}}],
        "style": STYLE,
        **extra,
    }


def start(api) -> str:
    answer = api.json("post", URL, {"event_id": str(api.event.pk)})
    assert answer.status_code == 201, answer.content
    return answer.json()["id"]


def webp(size=(1800, 600)):
    out = io.BytesIO()
    Image.new("RGB", size, "#a3806a").save(out, "WEBP")
    out.seek(0)
    out.name = "page.webp"
    return out


def upload(api, pk, picture=None):
    return api.post(
        f"{URL}/{pk}/previews",
        {"page": picture or webp()},
        HTTP_X_CSRFTOKEN=api.cookies["csrftoken"].value,
    )


def share(api, pk):
    name = upload(api, pk).json()["name"]
    answer = api.json("post", f"{URL}/{pk}/share", {"pages": [name]})
    assert answer.status_code == 200, answer.content
    return answer.json()["share_token"]


def test_album_starts_with_the_selected_photos_only(studio):
    pk = start(studio)
    data = studio.json("get", f"{URL}/{pk}").json()
    assert [p["filename"] for p in data["photos"]] == ["0.jpg", "1.jpg"]
    assert data["pages"] == [] and data["title"] == "Priya and Arun"


def test_album_needs_a_selection(studio):
    with bypass_rls():
        Selection.objects.all().delete()
    answer = studio.json("post", URL, {"event_id": str(studio.event.pk)})
    assert answer.status_code == 400 and "not selected" in answer.json()["detail"]
    assert studio.json("post", URL, {"event_id": "nope"}).status_code == 400


def test_pages_are_saved_and_checked(studio):
    pk = start(studio)
    good = page(studio.photos[0])
    assert studio.json("patch", f"{URL}/{pk}", {"pages": [good]}).status_code == 200
    saved = studio.json("get", f"{URL}/{pk}").json()["pages"][0]
    assert saved["photos"][0]["look"]["exposure"] == 10 and saved["photos"][0]["zoom"] == 1

    def broken(change):
        bad = copy.deepcopy(good)
        change(bad)
        return studio.json("patch", f"{URL}/{pk}", {"pages": [bad]}).status_code

    assert broken(lambda p: p["slots"][0].update(w=3)) == 400
    assert broken(lambda p: p["style"].update(background="red;}")) == 400
    assert broken(lambda p: p["photos"].append(p["photos"][0])) == 400
    assert (
        broken(lambda p: p["photos"][0].update(id="0" * 8 + "-0000-4000-8000-" + "0" * 12)) == 400
    )
    assert broken(lambda p: p.update(edited={"name": "a" * 32, "width": 9, "height": 3})) == 400


def test_edited_page_must_be_an_uploaded_jpeg(studio, bucket):
    pk = start(studio)
    slot = studio.json("post", f"{URL}/{pk}/edited").json()
    key = slot["url"].removeprefix("https://put.test/")
    edited = page(studio.photos[0], edited={"name": slot["name"], "width": 3600, "height": 1200})
    bucket[key] = b"<html>"
    assert studio.json("patch", f"{URL}/{pk}", {"pages": [edited]}).status_code == 400
    bucket[key] = b"\xff\xd8\xff\xe0picture"
    assert studio.json("patch", f"{URL}/{pk}", {"pages": [edited]}).status_code == 200
    assert slot["name"] in studio.json("get", f"{URL}/{pk}").json()["edited_urls"]


def test_templates_and_looks_are_saved_replaced_and_deleted(studio):
    template = {"style": STYLE, "layouts": [{"slots": [{"x": 0, "y": 0, "w": 1, "h": 1}]}]}
    for path, data in (("design-templates", template), ("design-looks", {"skin": 30})):
        first = studio.json("post", f"/api/v1/{path}", {"name": "Ours", "data": data})
        assert first.status_code == 201, first.content
        again = studio.json("post", f"/api/v1/{path}", {"name": "ours", "data": data})
        assert again.json()["id"] == first.json()["id"]
        assert len(studio.json("get", f"/api/v1/{path}").json()) == 1
        assert studio.json("post", f"/api/v1/{path}", {"name": "", "data": data}).status_code == 400
        assert studio.json("delete", f"/api/v1/{path}/{first.json()['id']}").status_code == 204
        assert studio.json("get", f"/api/v1/{path}").json() == []


def test_client_opens_the_link_and_answers(studio, bucket):
    pk = start(studio)
    token = share(studio, pk)
    studio.json("post", "/api/v1/auth/logout")
    url = f"/api/v1/album-preview/{token}"
    seen = studio.json("get", url).json()
    assert seen["studio_name"] and len(seen["pages"]) == 1 and "photos" not in seen
    assert studio.json("post", url, {"answer": "changes", "comment": " "}).status_code == 400
    assert studio.json("post", url, {"answer": "draft"}).status_code == 400
    asked = studio.json("post", url, {"answer": "changes", "comment": "Swap page 1"})
    assert asked.json()["status"] == "changes"
    assert studio.json("post", url, {"answer": "approved"}).json()["status"] == "approved"
    assert studio.json("post", url, {"answer": "changes", "comment": "x"}).status_code == 400
    assert studio.json("get", "/api/v1/album-preview/wrong").status_code == 404


def test_sharing_again_keeps_the_link_and_stopping_it_closes_the_page(studio, bucket):
    pk = start(studio)
    token = share(studio, pk)
    assert share(studio, pk) == token
    assert len([k for k in bucket if "/preview/" in k]) == 1  # the old picture is gone
    assert studio.json("delete", f"{URL}/{pk}/share").json()["status"] == "draft"
    assert studio.json("get", f"/api/v1/album-preview/{token}").status_code == 404


def test_only_real_page_pictures_are_accepted(studio, bucket):
    pk = start(studio)
    assert upload(studio, pk, webp((3000, 1000))).status_code == 400
    fake = io.BytesIO(b"RIFF0000WEBPnothing")
    fake.name = "page.webp"
    assert upload(studio, pk, fake).status_code == 400
    assert studio.json("post", f"{URL}/{pk}/share", {"pages": ["0" * 32]}).status_code == 400
    assert studio.json("post", f"{URL}/{pk}/share", {"pages": ["../x"]}).status_code == 400
    assert studio.json("post", f"{URL}/{pk}/share", {}).status_code == 400


def test_another_studio_sees_nothing(studio, make_studio):
    pk = start(studio)
    _, other = make_studio("other")
    studio.json("post", "/api/v1/auth/logout")
    assert studio.json("get", URL).status_code in (401, 403)
    login(studio, other)
    assert studio.json("get", URL).json() == []
    for method, path in (
        ("get", ""),
        ("patch", ""),
        ("delete", ""),
        ("post", "/edited"),
        ("post", "/share"),
    ):
        assert studio.json(method, f"{URL}/{pk}{path}", {}).status_code == 404
    assert studio.json("post", URL, {"event_id": str(studio.event.pk)}).status_code == 404


def test_deleting_an_album_removes_its_files(studio, bucket):
    pk = start(studio)
    share(studio, pk)
    assert studio.json("delete", f"{URL}/{pk}").status_code == 204
    assert bucket == {}
    with bypass_rls():
        assert AlbumDesign.objects.count() == 0
