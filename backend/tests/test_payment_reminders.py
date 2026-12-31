"""Payment reminders: when they are due, the automatic emails, and the studio's UPI ID."""

from datetime import timedelta

import pytest
from django.core import mail
from django.utils import timezone

from apps.accounts.models import User
from apps.billing.models import Plan, Subscription
from apps.bookings import tasks
from apps.bookings.models import Booking, PaymentReminder, PaymentSettings
from apps.core import tenancy
from apps.notifications.tasks import send_email

from .conftest import PASSWORD
from .test_bookings import URL, add, day, make_staff, pay, plan, studio  # noqa: F401
from .test_clients import outbox  # noqa: F401 - shared fixture

pytestmark = pytest.mark.django_db
SETTINGS = "/api/v1/studio/payments"


def booked(api, *rows, **extra):
    b = add(api, stage="booked", **extra)
    plan(api, b, *rows)
    return b


def due(api):
    return api.json("get", f"{URL}/reminders").json()["results"]


def answer(api, b, channel="whatsapp"):
    return api.json("post", f"{URL}/{b['id']}/reminders", {"channel": channel})


def later(days):
    """Move every date back, as if this many days had passed."""
    from django.db.models import F

    from apps.bookings.models import Instalment

    with tenancy.bypass_rls():
        Instalment.objects.update(due_on=F("due_on") - timedelta(days=days))
        for r in PaymentReminder.objects.exclude(due_on=None):
            r.due_on -= timedelta(days=days)
            r.save()


def run():
    return tasks.remind_payments(timestamp=0)


@pytest.fixture
def emailing(api, studio):  # noqa: F811
    r = api.json("patch", SETTINGS, {"upi_id": "lens@okaxis", "email_clients": True})
    assert r.status_code == 200, r.content
    with tenancy.bypass_rls():
        studio.phone, studio.contact_email = "919876543210", "hello@lens.test"
        studio.save()
    return studio


class TestWhenDue:
    def test_three_before_on_the_day_and_three_and_seven_after(self, api, studio):  # noqa: F811
        b = booked(api, ("Advance", 40000, 4))
        seen = []
        for n in range(-4, 20):
            if due(api):
                seen.append(n)
                answer(api, b)
                assert due(api) == []
            later(1)
        assert seen == [-3, 0, 3, 7]

    def test_everything_owed_is_one_reminder(self, api, studio):  # noqa: F811
        booked(api, ("A", 10000, -5), ("B", 20000, 2), ("C", 30000, 2), ("D", 5000, 30))
        (item,) = due(api)
        assert item["amount"] == 60000 and item["overdue"] == 10000
        assert [x["amount"] for x in item["lines"]] == [10000, 50000]

    def test_stops_when_paid_and_asks_only_for_the_rest(self, api, studio):  # noqa: F811
        b = booked(api, ("A", 10000, 0))
        pay(api, b, 4000)
        assert due(api)[0]["amount"] == 6000
        pay(api, b, 6000)
        assert due(api) == []

    @pytest.mark.parametrize("stage", ["enquiry", "cancelled"])
    def test_not_for_enquiries_or_cancelled(self, api, studio, stage):  # noqa: F811
        b = add(api, stage=stage)
        plan(api, b, ("A", 10000, 0))
        assert due(api) == []

    def test_saving_the_plan_again_does_not_ask_twice(self, api, studio):  # noqa: F811
        b = booked(api, ("A", 10000, 0))
        answer(api, b)
        plan(api, b, ("Renamed", 10000, 0))
        assert due(api) == []
        plan(api, b, ("Moved", 10000, 2))
        assert len(due(api)) == 1

    def test_skip_pause_and_a_reminder_off_schedule(self, api, studio):  # noqa: F811
        b = booked(api, ("A", 10000, 0))
        assert answer(api, b, "skipped").json()["reminders"]["sent"][0]["channel"] == "skipped"
        assert due(api) == []
        assert len(answer(api, b).json()["reminders"]["sent"]) == 2  # sent anyway
        assert len(answer(api, b, "skipped").json()["reminders"]["sent"]) == 2
        later(3)
        assert len(due(api)) == 1
        path = f"{URL}/{b['id']}/reminders"
        assert api.json("patch", path, {"paused": True}).json()["reminders"]["paused"] is True
        assert due(api) == []
        api.json("patch", path, {"paused": False})
        assert len(due(api)) == 1
        assert api.json("patch", path, {"paused": "yes"}).status_code == 400
        assert answer(api, b, "email").status_code == 400

    def test_count_on_the_clients_page(self, api, studio):  # noqa: F811
        booked(api, ("A", 10000, 0))
        assert api.json("get", URL).json()["overview"]["money"]["reminders_due"] == 1


class TestEmails:
    def test_client_gets_one_with_the_upi_id(self, api, emailing, outbox):  # noqa: F811
        b = booked(api, ("A", 40000, 0), email="priya@client.test")
        outbox.clear()
        assert run() == 1
        to, subject, body = outbox[-1]
        assert to == "priya@client.test" and subject == "Payment reminder from Lens"
        assert "₹40,000" in body and "lens@okaxis" in body and "+919876543210" in body
        assert body.reply_to == "hello@lens.test"
        assert run() == 0 and due(api) == []
        one = api.json("get", f"{URL}/{b['id']}").json()
        assert one["reminders"]["sent"][0]["channel"] == "email"
        later(3)
        assert run() == 1 and "overdue" not in outbox[-1][1] and "was due" in outbox[-1][2]

    def test_off_until_the_owner_turns_it_on(self, api, studio, outbox):  # noqa: F811
        booked(api, ("A", 40000, 0), email="priya@client.test")
        outbox.clear()
        assert run() == 1  # only the note to the owner
        assert outbox[0][0] == "owner@lens.test" and outbox[0][1] == "1 payment reminder to send"
        assert len(due(api)) == 1
        later(1)
        assert run() == 0  # the owner is told once, not every morning

    def test_old_dues_never_go_out_in_a_burst(self, api, emailing, outbox):  # noqa: F811
        booked(api, ("A", 40000, -40), email="priya@client.test")
        outbox.clear()
        assert run() == 0 and outbox == []
        assert len(due(api)) == 1  # still on the studio's list

    def test_catches_up_after_a_missed_morning(self, api, emailing, outbox):  # noqa: F811
        booked(api, ("A", 40000, -1), email="priya@client.test")
        assert run() == 1

    def test_not_when_paused_paid_or_already_reminded(self, api, emailing, outbox):  # noqa: F811
        rows, mail_to = ("A", 1000, 0), {"email": "c@client.test"}
        paused, paid, told = (booked(api, rows, **mail_to) for _ in range(3))
        api.json("patch", f"{URL}/{paused['id']}/reminders", {"paused": True})
        pay(api, paid, 1000)
        answer(api, told)
        outbox.clear()
        assert run() == 0 and outbox == []

    def test_not_after_the_plan_lapses_or_without_the_feature(
        self,
        api,
        emailing,
        outbox,  # noqa: F811
    ):
        booked(api, ("A", 1000, 0), email="c@client.test")
        outbox.clear()
        with tenancy.bypass_rls():
            Subscription.objects.update(plan=Plan.objects.get(code="starter"))
        assert run() == 1 and outbox[-1][0] == "owner@lens.test"
        with tenancy.bypass_rls():
            Subscription.objects.update(
                status="trialing", trial_ends_at=timezone.now() - timedelta(days=1)
            )
        assert run() == 0

    def test_daily_limit(self, api, emailing, outbox, monkeypatch):  # noqa: F811
        monkeypatch.setattr(tasks, "MAX_EMAILS_A_DAY", 1)
        for _ in range(3):
            booked(api, ("A", 1000, 0), email="c@client.test")
        outbox.clear()
        run()
        assert [m[0] for m in outbox] == ["c@client.test", "owner@lens.test"]

    def test_one_studio_failing_does_not_stop_the_rest(
        self,
        api,
        emailing,
        outbox,  # noqa: F811
        make_studio,
        monkeypatch,
    ):
        booked(api, ("A", 1000, 0))
        _, other = make_studio("other")
        api.login(username=other.email, password=PASSWORD)
        booked(api, ("A", 1000, 0))
        real = tasks._studio

        def broken(studio_id, *args):
            if studio_id == emailing.pk:
                raise RuntimeError("boom")
            return real(studio_id, *args)

        monkeypatch.setattr(tasks, "_studio", broken)
        outbox.clear()
        assert run() == 1 and outbox[-1][0] == other.email

    def test_replies_go_to_the_studio(self, settings):
        settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
        send_email("a@b.test", "Hi", "Text", "<p>Text</p>", reply_to="hello@lens.test")
        assert mail.outbox[0].reply_to == ["hello@lens.test"]
        assert mail.outbox[0].alternatives[0][0] == "<p>Text</p>"


class TestSettings:
    def test_owner_sets_the_upi_id(self, api, studio):  # noqa: F811
        assert api.json("get", SETTINGS).json() == {
            "upi_id": "",
            "email_clients": False,
            "email_allowed": True,
        }
        r = api.json("patch", SETTINGS, {"upi_id": " lens.light@okaxis "})
        assert r.json()["upi_id"] == "lens.light@okaxis"
        for bad in ("9876543210", "https://pay.me/x", "a b@ok", "me@mail.com"):
            assert "upi_id" in api.json("patch", SETTINGS, {"upi_id": bad}).json(), bad
        assert api.json("get", f"{URL}/reminders").json()["upi_id"] == "lens.light@okaxis"
        with tenancy.bypass_rls():
            assert PaymentSettings.objects.count() == 1

    def test_staff_may_read_when_allowed_but_never_change_it(self, api, studio):  # noqa: F811
        b = booked(api, ("A", 1000, 0))
        staff = make_staff(studio)
        api.login(username=staff.email, password=PASSWORD)
        for method, path in (
            ("get", SETTINGS),
            ("get", f"{URL}/reminders"),
            ("post", f"{URL}/{b['id']}/reminders"),
            ("patch", f"{URL}/{b['id']}/reminders"),
        ):
            assert api.json(method, path, {} if method != "get" else None).status_code == 403
        assert api.json("get", f"{URL}/{b['id']}").json()["reminders"] is None
        with tenancy.bypass_rls():
            User.objects.filter(pk=staff.pk).update(can_see_payments=True)
        assert api.json("get", SETTINGS).status_code == 200
        assert api.json("patch", SETTINGS, {"upi_id": "me@okaxis"}).status_code == 403

    def test_emails_need_the_plan_and_a_confirmed_address(self, api, studio):  # noqa: F811
        with tenancy.bypass_rls():
            User.objects.update(email_verified_at=None)
        assert api.json("patch", SETTINGS, {"email_clients": True}).status_code == 403
        with tenancy.bypass_rls():
            User.objects.update(email_verified_at=timezone.now())
            Subscription.objects.update(plan=Plan.objects.get(code="starter"))
        r = api.json("patch", SETTINGS, {"email_clients": True})
        assert r.status_code == 402 and "Studio or Pro" in r.json()["detail"]
        assert api.json("get", SETTINGS).json()["email_allowed"] is False

    def test_other_studios_cannot_reach_it(self, api, studio, make_studio):  # noqa: F811
        b = booked(api, ("A", 1000, 0))
        _, other = make_studio("other")
        api.login(username=other.email, password=PASSWORD)
        assert due(api) == [] and answer(api, b).status_code == 404
        tenancy.set_bypass(False)
        with tenancy.bypass_rls():
            assert Booking.objects.count() == 1
