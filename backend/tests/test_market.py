"""Studio Products: vendor accounts, listings and approval, the public pages, enquiries."""

import io
from datetime import timedelta

import pytest
from django.contrib.admin.sites import site
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from PIL import Image

from apps.accounts.models import User
from apps.billing.models import Subscription
from apps.core import storage, tenancy
from apps.market.admin import ListingAdmin, review
from apps.market.models import Enquiry, Listing, ListingPhoto
from apps.notifications.tasks import send_email
from apps.studios.models import Studio

from .conftest import PASSWORD

pytestmark = pytest.mark.django_db

MINE = "/api/v1/my-products"
PUBLIC = "/api/v1/products"
CAMERA = {
    "title": "Sony A7 IV body",
    "category": "cameras",
    "condition": "good",
    "description": "Two years old.\nShutter count 40,000.",
    "city": "Chennai",
    "sale_price": 145000,
}


@pytest.fixture
def bucket(monkeypatch):
    objects: dict[str, bytes] = {}
    monkeypatch.setattr(storage, "put_object", lambda k, d, t: objects.__setitem__(k, d))
    monkeypatch.setattr(storage, "delete_keys", lambda ks: [objects.pop(k, None) for k in ks])
    monkeypatch.setattr(storage, "signed_download_url", lambda k: f"https://files.test/{k}")
    return objects


@pytest.fixture
def mail(monkeypatch, django_capture_on_commit_callbacks):
    sent = []
    monkeypatch.setattr(send_email, "defer", lambda **kw: sent.append(kw))
    monkeypatch.setattr("django.db.transaction.on_commit", lambda f, **kw: f())
    return sent


@pytest.fixture
def seller(api, make_studio, bucket, mail):
    studio, owner = make_studio("lens")
    Studio.objects.filter(pk=studio.pk).update(phone="919876543210")
    login(api, owner.email)
    api.studio = studio
    return api


def login(api, email):
    assert (
        api.json("post", "/api/v1/auth/login", {"email": email, "password": PASSWORD}).status_code
        == 200
    )


def logout(api):
    api.json("post", "/api/v1/auth/logout")


def webp(size=(900, 600), exif=b"") -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, "#a3806a").save(out, "WEBP", exif=exif)
    return out.getvalue()


def add_photo(api, pk, data=None):
    api.get("/api/v1/auth/csrf")
    return api.post(
        f"{MINE}/{pk}/photos",
        {"photo": SimpleUploadedFile("p.webp", data or webp(), content_type="image/webp")},
        HTTP_X_CSRFTOKEN=api.cookies["csrftoken"].value,
    )


def act(api, pk, action):
    return api.json("post", f"{MINE}/{pk}/status", {"action": action})


def make_live(api, **changes) -> str:
    pk = api.json("post", MINE, {**CAMERA, **changes}).json()["id"]
    assert add_photo(api, pk).status_code == 201
    assert act(api, pk, "submit").json()["status"] == "pending"
    with tenancy.bypass_rls():
        review(Listing.objects.select_related("studio").get(pk=pk), "live")
    return pk


# ---- Vendor accounts ---------------------------------------------------------------------


def test_vendor_signs_up_without_a_subscription(api, mail):
    r = api.json(
        "post",
        "/api/v1/auth/signup",
        {
            "kind": "vendor", "studio_name": "Camera House", "full_name": "Ravi", "email": "ravi@shop.test",
            "phone": "98765 43210", "pincode": "600028", "password": PASSWORD, "password_confirm": PASSWORD,
        },
    )  # fmt: skip
    assert r.status_code == 201
    me = r.json()["user"]
    assert me["studio"]["kind"] == "vendor" and me["billing"] is None
    assert api.json("get", "/api/v1/auth/me").json()["user"]["billing"] is None
    # No events, staff or billing; products work.
    assert api.json("post", "/api/v1/events", {"title": "Wedding"}).status_code == 403
    assert api.json("get", "/api/v1/billing").status_code == 403
    assert (
        api.json("post", "/api/v1/staff", {"full_name": "A", "email": "a@shop.test"}).status_code
        == 403
    )
    assert api.json("post", MINE, CAMERA).status_code == 201
    with tenancy.bypass_rls():
        assert not Subscription.objects.filter(studio__name="Camera House").exists()


def test_sign_up_is_a_studio_unless_asked(api, mail):
    r = api.json(
        "post",
        "/api/v1/auth/signup",
        {
            "studio_name": "Lens", "full_name": "Ravi", "email": "ravi@lens.test", "phone": "98765 43210",
            "pincode": "600028", "password": PASSWORD, "password_confirm": PASSWORD,
        },
    )  # fmt: skip
    assert (
        r.json()["user"]["studio"]["kind"] == "studio"
        and r.json()["user"]["billing"]["state"] == "trial"
    )


# ---- Listings and approval ---------------------------------------------------------------


def test_from_draft_to_live(seller, mail, bucket):
    r = seller.json("post", MINE, CAMERA)
    assert r.status_code == 201 and r.json()["status"] == "draft"
    pk = r.json()["id"]
    assert "photo" in act(seller, pk, "submit").json()["detail"]
    r = add_photo(seller, pk)
    assert r.status_code == 201 and len(r.json()["photos"]) == 1 and len(bucket) == 2
    assert act(seller, pk, "submit").json()["status"] == "pending"
    assert mail[-1]["to"] == "contact@picksnap.in"
    # Not public until approved.
    assert seller.get(PUBLIC).json()["count"] == 0
    assert seller.get(f"{PUBLIC}/{pk}").status_code == 404
    with tenancy.bypass_rls():
        review(Listing.objects.select_related("studio").get(pk=pk), "live")
    assert mail[-1]["to"] == "owner@lens.test" and "is live" in mail[-1]["subject"]
    logout(seller)
    page = seller.get(PUBLIC).json()
    assert page["count"] == 1 and page["cities"] == ["Chennai"]
    detail = seller.get(f"{PUBLIC}/{pk}").json()
    assert detail["seller"] == {"name": "Lens", "kind": "studio"} and len(detail["photos"]) == 1
    assert "919876543210" not in str(detail) and "919876543210" not in str(page)


def test_sellers_cannot_approve_themselves(seller):
    pk = seller.json("post", MINE, {**CAMERA, "status": "live"}).json()["id"]
    seller.json("patch", f"{MINE}/{pk}", {"status": "live", "approved_at": "2026-01-01T00:00:00Z"})
    assert act(seller, pk, "resume").status_code == 400
    assert seller.get(f"{MINE}/{pk}").json()["status"] == "draft"


def test_sent_back_with_a_note_then_resubmitted(seller, mail):
    pk = seller.json("post", MINE, CAMERA).json()["id"]
    add_photo(seller, pk)
    act(seller, pk, "submit")
    with tenancy.bypass_rls():
        review(
            Listing.objects.select_related("studio").get(pk=pk),
            "rejected",
            "Show the serial number.",
        )
    assert "Show the serial number." in mail[-1]["body"]
    assert seller.get(f"{MINE}/{pk}").json()["review_note"] == "Show the serial number."
    r = act(seller, pk, "submit").json()
    assert r["status"] == "pending" and r["review_note"] == ""


def test_price_changes_stay_live_but_content_is_reviewed_again(seller):
    pk = make_live(seller)
    assert seller.json("patch", f"{MINE}/{pk}", {"sale_price": 140000}).json()["status"] == "live"
    assert (
        seller.json("patch", f"{MINE}/{pk}", {"title": "Something else"}).json()["status"]
        == "pending"
    )
    pk = make_live(seller)
    assert add_photo(seller, pk).json()["status"] == "pending"


def test_a_paused_product_cannot_change_and_skip_approval(seller):
    pk = make_live(seller)
    assert act(seller, pk, "pause").json()["status"] == "paused"
    assert seller.get(PUBLIC).json()["count"] == 0
    assert act(seller, pk, "resume").json()["status"] == "live"
    act(seller, pk, "sold")
    assert seller.json("patch", f"{MINE}/{pk}", {"title": "Swapped"}).json()["status"] == "draft"
    assert act(seller, pk, "resume").status_code == 400


@pytest.mark.parametrize(
    "changes, field",
    [
        ({"sale_price": None}, "sale_price"),
        ({"sale_price": 0}, "sale_price"),
        ({"sale_price": 99_999_999}, "sale_price"),
        ({"title": ""}, "title"),
        ({"category": "cars"}, "category"),
        ({"city": ""}, "city"),
    ],
)
def test_listing_checks(seller, changes, field):
    r = seller.json("post", MINE, {**CAMERA, **changes})
    assert r.status_code == 400 and field in r.json()


def test_switching_to_sale_only_drops_the_deposit(seller):
    pk = seller.json("post", MINE, {**CAMERA, "rent_per_day": 2500, "deposit": 20000}).json()["id"]
    r = seller.json("patch", f"{MINE}/{pk}", {"rent_per_day": None}).json()
    assert r["rent_per_day"] is None and r["deposit"] is None
    assert seller.json("patch", f"{MINE}/{pk}", {"sale_price": None}).status_code == 400


def test_needs_a_whatsapp_number_and_confirmed_email(seller):
    pk = seller.json("post", MINE, CAMERA).json()["id"]
    add_photo(seller, pk)
    Studio.objects.filter(pk=seller.studio.pk).update(phone="")
    assert "WhatsApp number" in act(seller, pk, "submit").json()["detail"]
    Studio.objects.filter(pk=seller.studio.pk).update(phone="919876543210")
    User.objects.filter(studio=seller.studio).update(email_verified_at=None)
    assert act(seller, pk, "submit").status_code == 403


# ---- Photos ------------------------------------------------------------------------------


def test_photos_are_checked_limited_and_cleaned(seller, bucket):
    pk = seller.json("post", MINE, CAMERA).json()["id"]
    assert add_photo(seller, pk, b"\x89PNG\r\n" + b"0" * 50).status_code == 400
    assert add_photo(seller, pk, b"RIFF\x10\x00\x00\x00WEBPVP8 " + b"\x00" * 64).status_code == 400
    assert add_photo(seller, pk, webp((2500, 100))).status_code == 400
    assert bucket == {}
    exif = Image.Exif()
    exif[0x010F] = "SecretCamera"
    assert add_photo(seller, pk, webp(exif=exif.tobytes())).status_code == 201
    assert not any(b"SecretCamera" in data for data in bucket.values())
    for _ in range(5):
        assert add_photo(seller, pk).status_code == 201
    assert add_photo(seller, pk).status_code == 400 and len(bucket) == 12
    photo = seller.get(f"{MINE}/{pk}").json()["photos"][0]["id"]
    assert len(seller.json("delete", f"{MINE}/{pk}/photos/{photo}").json()["photos"]) == 5
    assert len(bucket) == 10
    assert seller.json("delete", f"{MINE}/{pk}").status_code == 204 and bucket == {}


def test_a_live_product_keeps_its_last_photo(seller):
    pk = make_live(seller)
    photo = seller.get(f"{MINE}/{pk}").json()["photos"][0]["id"]
    assert seller.json("delete", f"{MINE}/{pk}/photos/{photo}").status_code == 400


# ---- Public search -----------------------------------------------------------------------


def test_search_and_filters(seller):
    make_live(seller)
    make_live(
        seller,
        title="Godox SL60W light",
        category="lighting",
        city="Madurai",
        sale_price=None,
        rent_per_day=600,
    )
    make_live(
        seller, title="Sigma 35mm lens", category="lenses", sale_price=42000, rent_per_day=900
    )

    def titles(query):
        return [row["title"] for row in seller.get(f"{PUBLIC}?{query}").json()["results"]]

    assert titles("") == ["Sigma 35mm lens", "Godox SL60W light", "Sony A7 IV body"]
    assert titles("q=sony+chennai") == ["Sony A7 IV body"]
    assert titles("category=lighting") == ["Godox SL60W light"]
    assert titles("type=buy&sort=low") == ["Sigma 35mm lens", "Sony A7 IV body"]
    assert titles("type=rent&sort=high") == ["Sigma 35mm lens", "Godox SL60W light"]
    assert titles("city=madurai") == ["Godox SL60W light"]
    assert titles("page=abc&category=nope&sort=x&q=%00") == titles("")
    assert titles("page=2") == []


def test_listings_of_a_switched_off_account_disappear(seller):
    pk = make_live(seller)
    Studio.objects.filter(pk=seller.studio.pk).update(is_active=False)
    assert (
        seller.get(PUBLIC).json()["count"] == 0 and seller.get(f"{PUBLIC}/{pk}").status_code == 404
    )


# ---- Separation between accounts ----------------------------------------------------------


def test_other_accounts_cannot_touch_a_listing(seller, make_studio):
    live = make_live(seller)
    draft = seller.json("post", MINE, CAMERA).json()["id"]
    _, other = make_studio("rival")
    login(seller, other.email)
    assert seller.get(MINE).json() == []
    for pk in (live, draft):
        assert seller.get(f"{MINE}/{pk}").status_code == 404
        assert seller.json("patch", f"{MINE}/{pk}", {"sale_price": 1}).status_code == 404
        assert seller.json("delete", f"{MINE}/{pk}").status_code == 404
        assert act(seller, pk, "sold").status_code == 404
        assert add_photo(seller, pk).status_code == 404
    logout(seller)
    assert seller.get(MINE).status_code == 403


def test_the_database_itself_hides_drafts_and_enquiries(seller, make_studio):
    live, draft = make_live(seller), seller.json("post", MINE, CAMERA).json()["id"]
    add_photo(seller, draft)
    seller.json(
        "post", f"{PUBLIC}/{live}/enquiries", {"kind": "buy", "name": "Anu", "phone": "9876543211"}
    )
    rival, _ = make_studio("rival")
    for studio_id in (None, rival.pk):
        tenancy.set_current_studio(studio_id)
        assert [str(x.pk) for x in Listing.objects.all()] == [live]
        assert [str(x.listing_id) for x in ListingPhoto.objects.all()] == [live]
        assert Enquiry.objects.count() == 0
        assert Listing.objects.filter(pk=live).update(title="Hacked") == 0


# ---- Enquiries ---------------------------------------------------------------------------


def test_a_buyer_asks_and_the_seller_sees_it(seller, mail):
    pk = make_live(seller, rent_per_day=2500)
    logout(seller)
    start = timezone.localdate() + timedelta(days=3)
    r = seller.json(
        "post",
        f"{PUBLIC}/{pk}/enquiries",
        {
            "kind": "rent", "name": "Anu", "phone": "98765 43211", "message": "For a wedding",
            "from_date": str(start), "to_date": str(start + timedelta(days=1)),
        },
    )  # fmt: skip
    assert r.status_code == 201 and r.json() == {
        "seller_name": "Lens",
        "seller_phone": "919876543210",
    }
    assert mail[-1]["to"] == "owner@lens.test" and "Anu wants to rent" in mail[-1]["subject"]
    assert seller.get(f"{MINE}/enquiries").status_code == 403
    login(seller, "owner@lens.test")
    [row] = seller.get(f"{MINE}/enquiries").json()
    assert row["phone"] == "919876543211" and row["message"] == "For a wedding"
    assert seller.get(f"{MINE}/{pk}").json()["enquiry_count"] == 1


def test_enquiry_checks(seller):
    pk = make_live(seller)

    def ask(**data):
        body = {"kind": "buy", "name": "Anu", "phone": "9876543211", **data}
        return seller.json("post", f"{PUBLIC}/{pk}/enquiries", body)

    assert "kind" in ask(kind="rent").json()
    assert "phone" in ask(phone="123").json()
    assert "name" in ask(name="").json()
    seller.json("patch", f"{MINE}/{pk}", {"rent_per_day": 100})
    today = timezone.localdate()
    assert "from_date" in ask(kind="rent").json()
    assert (
        "from_date"
        in ask(kind="rent", from_date=str(today - timedelta(days=1)), to_date=str(today)).json()
    )
    assert (
        "to_date"
        in ask(kind="rent", from_date=str(today), to_date=str(today - timedelta(days=1))).json()
    )
    act(seller, pk, "pause")
    assert ask().status_code == 404


def test_enquiries_are_limited_per_visitor(seller):
    pk = make_live(seller)
    body = {"kind": "buy", "name": "Anu", "phone": "9876543211"}
    codes = [seller.json("post", f"{PUBLIC}/{pk}/enquiries", body).status_code for _ in range(21)]
    assert codes == [201] * 20 + [429]


# ---- Admin -------------------------------------------------------------------------------


def test_admin_shows_waiting_products_and_approves(seller, client, mail, rf, monkeypatch):
    pk = seller.json("post", MINE, CAMERA).json()["id"]
    add_photo(seller, pk)
    act(seller, pk, "submit")
    page = ListingAdmin(Listing, site)
    monkeypatch.setattr(page, "message_user", lambda *a, **k: None)
    with tenancy.bypass_rls():
        listing = Listing.objects.get(pk=pk)
        assert "<img" in page.photo_preview(listing)
        page.approve(rf.get("/"), Listing.objects.all())
        assert Listing.objects.get(pk=pk).status == "live"
    assert "is live" in mail[-1]["subject"]
