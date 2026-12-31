"""The studio's public page: publishing, what visitors see, enquiries and link previews."""

import io
from datetime import timedelta
from pathlib import Path

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client
from django.utils import timezone
from PIL import Image

from apps.accounts.models import User
from apps.billing.models import Subscription
from apps.bookings.models import Booking
from apps.core import storage, tenancy
from apps.showcase import views
from apps.showcase.models import PagePhoto
from apps.studios.models import Studio

from .conftest import PASSWORD
from .test_bookings import day, make_staff, studio  # noqa: F401
from .test_clients import outbox  # noqa: F401 - shared fixture

pytestmark = pytest.mark.django_db
PAGE = "/api/v1/studio/page"
PUBLIC = "/api/v1/public/studios/lens"
ASK = {"name": "Priya", "phone": "98765 43210"}


@pytest.fixture
def bucket(monkeypatch):
    objects: dict[str, bytes] = {}
    monkeypatch.setattr(storage, "put_object", lambda k, d, t: objects.__setitem__(k, d))
    monkeypatch.setattr(storage, "delete_object", lambda k: objects.pop(k, None))
    monkeypatch.setattr(storage, "read_object", lambda k: objects[k])
    return objects


def picture(size=(90, 60), kind="WEBP"):
    out = io.BytesIO()
    Image.new("RGB", size, "brown").save(out, kind)
    return out.getvalue()


def upload(api, data=None):
    api.get("/api/v1/auth/csrf")
    return api.post(
        f"{PAGE}/photos",
        {"photo": SimpleUploadedFile("a.webp", data or picture())},
        HTTP_X_CSRFTOKEN=api.cookies["csrftoken"].value,
    )


def publish(api, on=True):
    return api.json("put", f"{PAGE}/published", {"published": on})


@pytest.fixture
def live(api, studio, bucket):  # noqa: F811
    assert upload(api).status_code == 201
    r = publish(api)
    assert r.status_code == 200, r.content
    return studio


@pytest.fixture
def visitor():
    return Client()


def ask(visitor, **fields):
    return visitor.post(f"{PUBLIC}/enquiries", {**ASK, **fields}, content_type="application/json")


class TestEditing:
    def test_words(self, api, studio):  # noqa: F811
        body = {
            "about": "We shoot weddings.",
            "services": ["Wedding films", "Wedding photography"],
            "areas": "Chennai, Madurai",
            "starting_price": 45000,
        }
        r = api.json("patch", PAGE, body).json()
        assert r["services"] == ["Wedding photography", "Wedding films"]  # always the same order
        assert (r["areas"], r["starting_price"]) == ("Chennai, Madurai", 45000)
        assert api.json("patch", PAGE, {"starting_price": None}).json()["starting_price"] is None
        for bad in ({"services": ["Loans"]}, {"starting_price": 0}, {"about": "x" * 1001}):
            assert api.json("patch", PAGE, bad).status_code == 400, bad

    def test_address(self, api, studio, make_studio):  # noqa: F811
        make_studio("other")
        assert api.json("patch", PAGE, {"slug": " Lens-Light "}).json()["slug"] == "lens-light"
        assert api.json("patch", PAGE, {"slug": "lens-light"}).status_code == 200
        for bad in ("other", "ab", "a b c", "-lens", "lens--light", "a/b/c", "தமிழ்"):
            assert "slug" in api.json("patch", PAGE, {"slug": bad}).json(), bad

    def test_photos(self, api, studio, bucket):  # noqa: F811
        for _ in range(3):
            r = upload(api)
        a, b, c = [p["id"] for p in r.json()["photos"]]
        assert (r.json()["photos"][0]["width"], len(bucket)) == (90, 6)
        with Image.open(io.BytesIO(next(v for k, v in bucket.items() if k[-3:] == "jpg"))) as jpg:
            assert (jpg.format, jpg.size) == ("JPEG", (1200, 630))
        r = api.json("put", f"{PAGE}/photos", {"ids": [c, a, b]})
        assert [p["id"] for p in r.json()["photos"]] == [c, a, b]
        for bad in ([a, b], [a, a, b], [a, b, c, c], "x", None):
            assert api.json("put", f"{PAGE}/photos", {"ids": bad}).status_code == 400
        r = api.json("delete", f"{PAGE}/photos/{a}")
        assert [p["id"] for p in r.json()["photos"]] == [c, b] and len(bucket) == 4

    def test_wrong_files(self, api, studio, bucket, monkeypatch):  # noqa: F811
        broken = b"RIFF\x10\x00\x00\x00WEBPVP8 " + b"\x00" * 64
        for bad in (picture(kind="JPEG"), broken, picture((2500, 10)), b"x" * (451 * 1024)):
            r = upload(api, bad)
            assert r.status_code == 400 and "photo" in r.json()
        assert bucket == {}
        monkeypatch.setattr(PagePhoto, "MAX_PER_STUDIO", 1)
        assert upload(api).status_code == 201 and upload(api).status_code == 400

    def test_owner_only(self, api, studio):  # noqa: F811
        staff = make_staff(studio)
        api.login(username=staff.email, password=PASSWORD)
        assert api.json("get", PAGE).status_code == 403
        assert publish(api).status_code == 403 and upload(api).status_code == 403

    def test_another_studio_cannot_touch_the_photos(self, api, live, make_studio):
        with tenancy.bypass_rls():
            photo = PagePhoto.objects.get()
        _, other = make_studio("other")
        api.login(username=other.email, password=PASSWORD)
        assert api.json("delete", f"{PAGE}/photos/{photo.pk}").status_code == 404
        assert api.json("get", PAGE).json()["photos"] == []


class TestPublishing:
    def test_needs_a_photo_and_a_confirmed_email(self, api, studio, bucket):  # noqa: F811
        assert "photo" in publish(api).json()["detail"]
        upload(api)
        with tenancy.bypass_rls():
            User.objects.update(email_verified_at=None)
        assert publish(api).status_code == 403
        assert api.json("put", f"{PAGE}/published", {"published": "yes"}).status_code == 400

    def test_a_draft_is_seen_only_by_its_own_studio(
        self,
        api,
        studio,  # noqa: F811
        bucket,
        visitor,
        make_studio,
    ):
        upload(api)
        assert visitor.get(PUBLIC).status_code == 404 and ask(visitor).status_code == 404
        assert visitor.get(f"{PUBLIC}/preview.jpg").status_code == 404
        assert api.get(PUBLIC).json()["live"] is False
        _, other = make_studio("other")
        api.login(username=other.email, password=PASSWORD)
        assert api.get(PUBLIC).status_code == 404

    def test_the_last_photo_stays_while_live(self, api, live):
        with tenancy.bypass_rls():
            path = f"{PAGE}/photos/{PagePhoto.objects.get().pk}"
        assert api.json("delete", path).status_code == 400
        assert publish(api, False).json()["published"] is False
        assert api.json("delete", path).status_code == 200


class TestVisitors:
    def test_shows_only_public_details(self, api, live, visitor):
        with tenancy.bypass_rls():
            Studio.objects.filter(pk=live.pk).update(
                phone="919876543210", city="Chennai", address="12 Secret Street", pincode="600028"
            )
        r = visitor.get(PUBLIC)
        data = r.json()
        assert data["live"] and data["name"] == "Lens" and data["areas"] == "Chennai"
        assert len(data["photos"]) == 1 and data["phone"] == "919876543210"
        assert "Secret" not in r.content.decode() and "600028" not in r.content.decode()

    def test_a_studio_user_can_open_another_studios_page(self, api, live, make_studio):
        _, other = make_studio("other")
        api.login(username=other.email, password=PASSWORD)
        assert len(api.get(PUBLIC).json()["photos"]) == 1

    def test_goes_away_when_unpublished_lapsed_or_closed(self, api, live, visitor):
        publish(api, False)
        assert visitor.get(PUBLIC).status_code == 404
        publish(api)
        with tenancy.bypass_rls():
            Studio.objects.update(is_active=False)
        assert visitor.get(PUBLIC).status_code == 404
        with tenancy.bypass_rls():
            Studio.objects.update(is_active=True)
            Subscription.objects.update(
                status="trialing", trial_ends_at=timezone.now() - timedelta(days=1)
            )
        assert visitor.get(PUBLIC).status_code == 404 and ask(visitor).status_code == 404
        assert publish(api).status_code == 402
        assert publish(api, False).status_code == 200  # taking it down always works


class TestEnquiries:
    def test_becomes_a_client_and_the_owner_hears(self, api, live, visitor, outbox):  # noqa: F811
        outbox.clear()
        r = ask(
            visitor,
            email="priya@client.test",
            occasion="Wedding",
            date=day(90),
            venue="Madurai",
            message="<b>Are you free?</b>",
        )
        assert (r.status_code, r.json()) == (201, {"sent": True})
        (row,) = api.json("get", "/api/v1/bookings").json()["results"]
        assert (row["client_name"], row["stage"], row["source"]) == ("Priya", "enquiry", "page")
        assert row["phone"] == "919876543210"
        assert (row["functions"][0]["name"], row["functions"][0]["venue"]) == ("Wedding", "Madurai")
        ((to, subject, body),) = outbox
        assert to == "owner@lens.test" and subject == "New enquiry from Priya"
        assert body.reply_to == "priya@client.test" and row["id"] in body
        assert "<b>Are" not in body.html

    def test_only_name_and_phone_are_needed(self, api, live, visitor):
        assert ask(visitor).status_code == 201
        with tenancy.bypass_rls():
            assert Booking.objects.get().functions.count() == 0

    def test_mistakes(self, api, live, visitor):
        for field, bad in (
            ("name", ""),
            ("name", "A\nBcc: x@y.test"),
            ("phone", "123"),
            ("email", "nope"),
            ("date", day(-1)),
            ("message", "x" * 1001),
        ):
            r = ask(visitor, **{field: bad})
            assert r.status_code == 400 and field in r.json(), (field, bad)

    def test_programs_that_fill_every_box_are_ignored(self, api, live, visitor, outbox):  # noqa: F811
        outbox.clear()
        assert ask(visitor, company="Spam Ltd").status_code == 201
        assert outbox == [] and api.json("get", "/api/v1/bookings").json()["results"] == []

    def test_limits(self, api, live, visitor, monkeypatch):
        monkeypatch.setattr(views, "MAX_ENQUIRIES_A_DAY", 1)
        assert ask(visitor).status_code == 201
        r = ask(visitor)
        assert r.status_code == 429 and "directly" in r.json()["detail"]
        for _ in range(19):
            r = ask(visitor, name="")
        assert r.status_code == 429  # by address, whatever they send


class TestLinkPreview:
    @pytest.fixture(autouse=True)
    def _app(self, settings, tmp_path):
        source = Path(__file__).parents[2] / "frontend/index.html"
        tags = (
            source.read_text()
            if source.exists()  # the container mounts only the backend
            else "<title>PickSnap: client photo selection for wedding studios</title>"
            '<meta property="og:image" content="https://picksnap.in/static/og-image.png" />'
            '<meta property="og:image:type" content="image/png" />'
            '<meta property="og:description" content="Share every wedding as a private gallery '
            "your couple opens on WhatsApp. They pick their favourites; you get the final "
            'list." />'
        )
        (tmp_path / "index.html").write_text(tags)
        settings.FRONTEND_DIST = tmp_path
        settings.APP_URL = "https://picksnap.in"

    def test_names_the_studio_and_shows_its_cover(self, api, live, visitor, bucket):
        with tenancy.bypass_rls():
            Studio.objects.filter(pk=live.pk).update(name='Lens "><script>', city="Chennai")
        api.json("patch", PAGE, {"about": "Quiet, honest photos.\n" + "word " * 60})
        r = visitor.get("/s/lens")
        html = r.content.decode()
        assert r.status_code == 200 and "<script>:" not in html
        assert "Lens &quot;&gt;&lt;script&gt;: wedding photography in Chennai</title>" in html
        assert "Quiet, honest photos. word" in html and "…" in html
        assert "og-image.png" not in html and "image/jpeg" in html
        image = html.split('og:image" content="https://picksnap.in')[1].split('"')[0]
        r = visitor.get(image)
        assert r["Content-Type"] == "image/jpeg" and "public" in r["Cache-Control"]
        with Image.open(io.BytesIO(r.content)) as jpg:
            assert jpg.size == (1200, 630)

    def test_a_page_that_is_not_live_gives_nothing_away(self, api, studio, visitor):  # noqa: F811
        for path in ("/s/lens", "/s/nobody", "/s/"):
            r = visitor.get(path)
            assert r.status_code == 404 and "Lens" not in r.content.decode()
