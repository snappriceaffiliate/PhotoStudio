"""Clients, bookings and payments."""

from datetime import timedelta

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.accounts.models import User
from apps.bookings.models import Booking, ReceiptCounter
from apps.bookings.money import rupees
from apps.core import tenancy
from apps.events.models import Event

from .conftest import PASSWORD
from .test_clients import outbox, photo_ids, shared  # noqa: F401 - shared fixtures

pytestmark = pytest.mark.django_db
URL = "/api/v1/bookings"


def day(n):
    return str(timezone.localdate() + timedelta(days=n))


@pytest.fixture
def studio(api, make_studio):
    studio, owner = make_studio("lens")
    api.login(username=owner.email, password=PASSWORD)
    return studio


def add(api, **fields):
    r = api.json("post", URL, {"client_name": "Priya & Arun", "price": 100000, **fields})
    assert r.status_code == 201, r.content
    return r.json()


def pay(api, booking, amount, on=0, **extra):
    body = {"amount": amount, "received_on": day(on), "method": "upi", **extra}
    return api.json("post", f"{URL}/{booking['id']}/payments", body)


def plan(api, booking, *rows):
    body = {"plan": [{"label": a, "amount": b, "due_on": day(c)} for a, b, c in rows]}
    return api.json("put", f"{URL}/{booking['id']}/plan", body)


def make_staff(studio, sees=False):
    with tenancy.bypass_rls():
        return User.objects.create_user(
            email="staff@lens.test",
            password=PASSWORD,
            full_name="Staff",
            studio=studio,
            role="staff",
            can_see_payments=sees,
        )


class TestBooking:
    def test_create_with_functions_in_date_order(self, api, studio):
        b = add(
            api,
            phone="98765 43210",
            package="Gold",
            functions=[
                {"name": "Reception", "date": day(3), "venue": "Hall"},
                {"name": "Haldi", "date": day(1)},
                {"name": "Pre-wedding", "date": None},
            ],
        )
        assert b["phone"] == "919876543210" and b["stage"] == "enquiry"
        assert [f["name"] for f in b["functions"]] == ["Haldi", "Reception", "Pre-wedding"]
        assert b["money"]["balance"] == 100000

    def test_edit_replaces_functions_only_when_sent(self, api, studio):
        b = add(api, functions=[{"name": "Haldi", "date": day(1)}])
        path = f"{URL}/{b['id']}"
        r = api.json("patch", path, {"notes": "Drone wanted\nVeg food"}).json()
        assert len(r["functions"]) == 1 and r["notes"].startswith("Drone")
        r = api.json("patch", path, {"functions": []}).json()
        assert r["functions"] == []

    @pytest.mark.parametrize(
        "bad", [{"client_name": ""}, {"phone": "123"}, {"price": 0}, {"price": 10.5}]
    )
    def test_bad_input(self, api, studio, bad):
        r = api.json("post", URL, {"client_name": "A", **bad})
        assert r.status_code == 400 and list(bad)[0] in r.json()

    def test_only_owner_deletes(self, api, studio):
        b = add(api)
        staff = make_staff(studio)
        api.login(username=staff.email, password=PASSWORD)
        assert api.json("delete", f"{URL}/{b['id']}").status_code == 403
        api.login(username="owner@lens.test", password=PASSWORD)
        assert api.json("delete", f"{URL}/{b['id']}").status_code == 204

    def test_other_studios_see_nothing(self, api, studio, make_studio):
        b = add(api)
        _, other = make_studio("other")
        api.login(username=other.email, password=PASSWORD)
        assert api.json("get", URL).json()["results"] == []
        path = f"{URL}/{b['id']}"
        assert api.json("get", path).status_code == 404
        assert api.json("patch", path, {"notes": "x"}).status_code == 404
        assert api.json("delete", path).status_code == 404
        assert pay(api, b, 1).status_code == 404
        assert plan(api, b).status_code == 404
        assert api.json("post", f"{path}/event", {}).status_code == 404

    def test_needs_login(self, client):
        assert client.get(URL).status_code in (401, 403)


class TestMoney:
    def test_rupees(self):
        assert [rupees(n) for n in (5, 999, 1000, 100000, 12345678)] == [
            "₹5",
            "₹999",
            "₹1,000",
            "₹1,00,000",
            "₹1,23,45,678",
        ]

    def test_payments_fill_the_plan_in_date_order(self, api, studio):
        b = add(api)
        r = plan(api, b, ("Last", 30000, 20), ("Advance", 20000, -10), ("Second", 40000, -1))
        money = r.json()["money"]
        assert money["overdue"] == 60000 and money["unplanned"] == 10000
        money = pay(api, b, 50000).json()["money"]
        assert [p["state"] for p in money["plan"]] == ["paid", "overdue", "due"]
        assert money["overdue"] == 10000 and money["balance"] == 50000
        assert money["next_due"]["label"] == "Second" and money["next_due"]["amount"] == 10000

    def test_due_today_is_not_overdue(self, api, studio):
        b = add(api)
        money = plan(api, b, ("Advance", 20000, 0)).json()["money"]
        assert money["overdue"] == 0 and money["due_soon"] == 20000

    def test_first_payment_confirms_an_enquiry(self, api, studio):
        b = add(api)
        assert pay(api, b, 10000).json()["stage"] == "booked"

    def test_cannot_pay_more_than_the_balance(self, api, studio):
        b = add(api)
        r = pay(api, b, 100001)
        assert r.status_code == 400 and "₹1,00,000" in r.json()["amount"][0]
        assert pay(api, b, 100000).status_code == 201
        assert "paid in full" in pay(api, b, 1).json()["amount"][0]

    def test_needs_a_price_and_no_future_date(self, api, studio):
        b = add(api, price=None)
        assert "price first" in pay(api, b, 10).json()["amount"][0]
        assert "price first" in plan(api, b, ("A", 1, 1)).json()["detail"]
        b = add(api)
        assert "received_on" in pay(api, b, 10, on=1).json()

    def test_price_cannot_go_below_paid_or_planned(self, api, studio):
        b = add(api)
        pay(api, b, 30000)
        path = f"{URL}/{b['id']}"
        assert "already paid" in api.json("patch", path, {"price": 20000}).json()["price"][0]
        assert api.json("patch", path, {"price": None}).status_code == 400
        plan(api, b, ("All", 90000, 5))
        assert "plan" in api.json("patch", path, {"price": 80000}).json()["price"][0]
        assert plan(api, b, ("All", 100001, 5)).status_code == 400
        assert api.json("patch", path, {"price": 90000}).status_code == 200

    def test_cancelled_payment_stays_listed_and_numbers_never_repeat(self, api, studio):
        b = add(api)
        first = pay(api, b, 10000).json()["payments"][0]
        cancel = f"{URL}/{b['id']}/payments/{first['id']}/cancel"
        r = api.json("post", cancel).json()
        assert r["money"]["paid"] == 0 and r["payments"][0]["cancelled_at"]
        assert api.json("post", cancel).status_code == 200
        assert first["receipt_no"] == 1
        api.json("delete", f"{URL}/{b['id']}")
        again = pay(api, add(api), 5).json()["payments"][0]
        assert again["receipt_no"] == 2
        with tenancy.bypass_rls():
            assert ReceiptCounter.objects.count() == 1


class TestWhoSeesMoney:
    def test_staff_without_permission(self, api, studio):
        b = add(api)
        pay(api, b, 5000)
        staff = make_staff(studio)
        api.login(username=staff.email, password=PASSWORD)
        assert api.json("get", "/api/v1/auth/me").json()["user"]["sees_payments"] is False
        body = api.json("get", URL)
        assert body.json()["overview"]["money"] is None
        assert body.json()["results"][0]["money"] is None
        path = f"{URL}/{b['id']}"
        one = api.json("get", path).json()
        assert one["money"] is None and one["payments"] is None and "price" not in one
        assert api.json("patch", path, {"price": 1}).status_code == 403
        assert api.json("post", URL, {"client_name": "B", "price": 5}).status_code == 403
        assert pay(api, b, 1).status_code == 403
        assert plan(api, b).status_code == 403
        cancel = f"{path}/payments/{b['id']}/cancel"
        assert api.json("post", cancel).status_code == 403
        assert api.json("post", URL, {"client_name": "B"}).status_code == 201
        assert api.json("patch", path, {"stage": "shot"}).json()["stage"] == "shot"

    def test_owner_turns_it_on(self, api, studio):
        b = add(api)
        staff = make_staff(studio)
        path = f"/api/v1/staff/{staff.pk}"
        r = api.json("patch", path, {"can_see_payments": True, "role": "owner"})
        assert r.json()["can_see_payments"] is True and r.json()["role"] == "staff"
        api.login(username=staff.email, password=PASSWORD)
        assert pay(api, b, 5000).status_code == 201
        assert api.json("patch", path, {"can_see_payments": True}).status_code == 403


class TestStage:
    def test_follows_the_gallery(self, api, shared):  # noqa: F811
        with tenancy.bypass_rls():
            event = Event.objects.get()
        b = add(api)
        path = f"{URL}/{b['id']}"
        linked = api.json("post", f"{path}/event", {"event": str(event.pk)}).json()
        assert linked["stage"] == "shared"
        assert api.json("get", URL).json()["overview"]["waiting_for_selection"] == 1
        r = api.json("patch", path, {"stage": "booked"})
        assert r.status_code == 400 and "Photos shared" in r.json()["stage"][0]
        guest = shared["guest"]
        guest.json("put", f"/api/v1/client/selections/{photo_ids(guest)[0]}")
        assert guest.json("post", "/api/v1/client/submit").status_code in (200, 201)
        assert api.json("get", path).json()["stage"] == "selected"
        assert api.json("get", URL).json()["overview"]["waiting_for_selection"] == 0
        # Deleting the finished event keeps what the booking had reached.
        assert api.json("delete", f"/api/v1/events/{event.pk}").status_code == 204
        after = api.json("get", path).json()
        assert after["event"] is None and after["stage"] == "selected"
        assert api.json("patch", path, {"stage": "delivered"}).json()["stage"] == "delivered"

    def test_create_event_from_booking(self, api, studio):
        b = add(api, functions=[{"name": "B", "date": day(9)}, {"name": "A", "date": day(4)}])
        path = f"{URL}/{b['id']}/event"
        made = api.json("post", path, {}).json()["event"]
        assert made["title"] == "Priya & Arun"
        with tenancy.bypass_rls():
            assert str(Event.objects.get().event_date) == day(4)
        assert api.json("post", path, {}).status_code == 400
        other = f"{URL}/{add(api)['id']}/event"
        assert api.json("post", other, {"event": made["id"]}).status_code == 400
        assert api.json("post", other, {"event": "junk"}).status_code == 400
        assert api.json("delete", path).json()["event"] is None

    def test_cannot_link_another_studios_event(self, api, studio, make_studio):
        other, _ = make_studio("other")
        with tenancy.bypass_rls():
            theirs = Event.objects.create(studio=other, title="Theirs")
        b = add(api)
        r = api.json("post", f"{URL}/{b['id']}/event", {"event": str(theirs.pk)})
        assert r.status_code == 400


class TestOverview:
    def test_week_and_totals_leave_out_enquiries_and_cancelled(self, api, studio):
        soon = [{"name": "Muhurtham", "date": day(6), "venue": "Temple"}]
        late = [{"name": "Later", "date": day(7)}, {"name": "Past", "date": day(-1)}]
        b = add(api, stage="booked", functions=soon + late)
        plan(api, b, ("Advance", 40000, -2), ("Rest", 60000, 7))
        add(api, client_name="Enquiry", functions=soon)
        add(api, client_name="Gone", stage="cancelled", functions=soon)
        o = api.json("get", URL).json()["overview"]
        assert [(w["client_name"], w["name"]) for w in o["week"]] == [("Priya & Arun", "Muhurtham")]
        assert o["money"] == {
            "to_collect": 100000,
            "overdue": 40000,
            "overdue_clients": 1,
            "due_soon": 60000,
            "due_soon_days": 7,
            "reminders_due": 1,
        }

    def test_same_number_of_queries_for_more_clients(self, api, studio):
        def count():
            with CaptureQueriesContext(connection) as seen:
                api.json("get", URL)
            return len(seen)

        def one(n):
            b = add(api, client_name=f"C{n}", functions=[{"name": "A", "date": day(n)}])
            plan(api, b, ("Advance", 100, n))
            pay(api, b, 50)
            api.json("post", f"{URL}/{b['id']}/event", {})

        one(0)
        before = count()
        for n in range(1, 6):
            one(n)
        assert count() == before


def test_rows_are_isolated_in_the_database(api, studio, make_studio):
    add(api)
    other, _ = make_studio("other")
    tenancy.set_current_studio(other.pk)
    tenancy.set_bypass(False)
    assert Booking.objects.count() == 0
