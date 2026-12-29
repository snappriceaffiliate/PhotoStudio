"""The numbers on the studio's Home screen."""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.accounts.models import User
from apps.core import tenancy
from apps.design.models import AlbumDesign
from apps.events.models import Event
from apps.market.models import Enquiry, Listing
from apps.photos.models import Photo
from apps.studios.models import Studio

from .conftest import PASSWORD

pytestmark = pytest.mark.django_db

URL = "/api/v1/studio/home"


def fill(studio):
    event = Event.objects.create(studio=studio, title="Wedding", status="submitted")
    Event.objects.create(studio=studio, title="From a folder", album_only=True)
    AlbumDesign.objects.create(studio=studio, event=event, title="Album", status="approved")
    listing = Listing.objects.create(
        studio=studio, title="Lens", category="lenses", condition="good", city="Chennai",
        sale_price=5000, status="live",
    )  # fmt: skip
    for age in (1, 8):
        row = Enquiry.objects.create(
            studio=studio, listing=listing, kind="buy", name="Buyer", phone="919876543210"
        )
        Enquiry.objects.filter(pk=row.pk).update(created_at=timezone.now() - timedelta(days=age))


def test_home_counts_only_the_studios_own_work(api, make_studio):
    assert api.get(URL).status_code in (401, 403)
    (studio, owner), (other, _) = make_studio("lens"), make_studio("other")
    with tenancy.bypass_rls():
        fill(studio)
        fill(other)
    body = {"email": owner.email, "password": PASSWORD}
    assert api.json("post", "/api/v1/auth/login", body).status_code == 200
    assert api.get(URL).json() == {
        "events": {"submitted": 1},
        "albums": {"approved": 1},
        "products": {"live": 1},
        "enquiries_this_week": 1,
        "start": None,  # the client has chosen: nothing left to show
    }


def start_of(api):
    return api.get(URL).json()["start"]


def test_studio_steps_tick_themselves(api, make_studio):
    (studio, owner), (other, _) = make_studio("lens"), make_studio("other")
    with tenancy.bypass_rls():
        fill(other)
    api.json("post", "/api/v1/auth/login", {"email": owner.email, "password": PASSWORD})
    assert start_of(api) == {
        "done": {"event": False, "photos": False, "shared": False, "chosen": False},
        "next_id": None,
        "logo": False,
    }

    def step():
        start = start_of(api)
        return [k for k, done in start["done"].items() if done], start["next_id"]

    with tenancy.bypass_rls():
        # Photos of an album started from a folder are not an event's photos.
        hidden = Event.objects.create(studio=studio, title="Folder", album_only=True)
        Photo.objects.create(studio=studio, event=hidden, original_filename="a.jpg", status="ready")
        event = Event.objects.create(studio=studio, title="Wedding")
    assert step() == (["event"], str(event.pk))
    with tenancy.bypass_rls():
        Photo.objects.create(studio=studio, event=event, original_filename="b.jpg", status="ready")
        Event.objects.create(studio=studio, title="Newer, still empty")
    assert step() == (["event", "photos"], str(event.pk))
    with tenancy.bypass_rls():
        Event.objects.filter(pk=event.pk).update(status="shared")
    assert step() == (["event", "photos", "shared"], str(event.pk))
    with tenancy.bypass_rls():
        Event.objects.filter(pk=event.pk).update(status="submitted")
    assert start_of(api) is None


def test_only_the_owner_sees_and_hides_the_steps(api, make_studio):
    studio, owner = make_studio("lens")
    with tenancy.bypass_rls():
        User.objects.create_user(
            email="staff@lens.test", password=PASSWORD, full_name="S", studio=studio, role="staff"
        )
    api.json("post", "/api/v1/auth/login", {"email": "staff@lens.test", "password": PASSWORD})
    assert start_of(api) is None
    assert api.json("post", URL, {}).status_code == 403
    api.json("post", "/api/v1/auth/logout", {})
    api.json("post", "/api/v1/auth/login", {"email": owner.email, "password": PASSWORD})
    assert start_of(api) is not None
    assert api.json("post", URL, {}).status_code == 204
    assert start_of(api) is None


def test_vendor_steps(api, make_studio):
    studio, owner = make_studio("shop")
    Studio.objects.filter(pk=studio.pk).update(kind="vendor")
    api.json("post", "/api/v1/auth/login", {"email": owner.email, "password": PASSWORD})
    assert not any(start_of(api)["done"].values())
    Studio.objects.filter(pk=studio.pk).update(city="Chennai")
    with tenancy.bypass_rls():
        item = Listing.objects.create(
            studio=studio, title="Lens", category="lenses", condition="good", city="Chennai",
            sale_price=5000,
        )  # fmt: skip
    assert start_of(api) == {
        "done": {"profile": True, "product": True, "sent": False, "live": False},
        "next_id": str(item.pk),
    }
    with tenancy.bypass_rls():
        Listing.objects.filter(pk=item.pk).update(status="pending")
    assert start_of(api)["done"]["sent"] and start_of(api)["next_id"] is None
    with tenancy.bypass_rls():
        Listing.objects.filter(pk=item.pk).update(status="sold", approved_at=timezone.now())
    assert start_of(api) is None
