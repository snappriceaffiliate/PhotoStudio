"""The platform owner's tracking dashboard: who may open it, what it measures, what it costs."""

import json
from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.core.management import call_command
from django.test import Client
from django.utils import timezone
from django_otp.oath import totp
from django_otp.plugins.otp_totp.models import TOTPDevice

from apps.accounts.models import User
from apps.billing.models import Plan, Subscription, WebhookEvent
from apps.core import storage, tenancy
from apps.tracking import charts, cloudflare, collect, costs, tasks, views
from apps.tracking.models import CostItem, Snapshot, TrackingSettings
from apps.tracking.templatetags import tracking as show

pytestmark = pytest.mark.django_db
PASSWORD = "x-strong-pass-91"
URL = "/admin/tracking/"
ACCOUNT = "0123456789abcdef0123456789abcdef"


def signed_in(**extra) -> Client:
    with tenancy.bypass_rls():
        user = User.objects.create_user(
            email="admin@platform.test", password=PASSWORD, full_name="Admin", **extra
        )
        device = TOTPDevice.objects.create(user=user, name="app", confirmed=True)
    client = Client()
    client.post(
        "/admin/login/?next=/admin/",
        {
            "username": user.email,
            "password": PASSWORD,
            "otp_token": f"{totp(device.bin_key):06d}",
        },
    )
    return client


@pytest.fixture
def owner():
    return signed_in(is_staff=True, is_superuser=True)


@pytest.fixture
def bucket(monkeypatch):
    files: list[tuple[str, int]] = []
    monkeypatch.setattr(storage, "each_object", lambda: iter(files))
    return files


@pytest.fixture
def no_wait(monkeypatch):
    monkeypatch.setattr(collect, "_cpu_percent", lambda wait: 12.5)


class TestWhoMayOpenIt:
    def test_visitors_and_studios_are_sent_to_the_admin_login(self, make_studio, api):
        assert Client().get(URL).status_code == 302
        _, user = make_studio("alpha")
        client = Client()
        client.force_login(user)
        assert client.get(URL).status_code == 302

    def test_a_superuser_without_the_second_step_is_sent_to_the_login(self):
        with tenancy.bypass_rls():
            user = User.objects.create_superuser(
                email="admin@platform.test", password=PASSWORD, full_name="Admin"
            )
        client = Client()
        client.force_login(user)
        assert client.get(URL).status_code == 302
        assert client.post(URL).status_code == 302

    def test_other_staff_are_refused(self):
        client = signed_in(is_staff=True)
        assert client.get("/admin/").status_code == 200
        assert client.get(URL).status_code == 403
        assert client.get("/admin/tracking/costitem/").status_code == 403
        assert client.get("/admin/tracking/trackingsettings/").status_code == 403

    def test_the_admin_pages_below_it_still_open(self, owner):
        assert URL in owner.get("/admin/").content.decode()
        assert owner.get("/admin/tracking/costitem/").status_code == 200
        response = owner.get("/admin/tracking/trackingsettings/", follow=True)
        assert response.status_code == 200 and TrackingSettings.objects.count() == 1


class TestPage:
    def test_opens_with_nothing_measured_yet(self, owner, no_wait):
        page = owner.get(URL)
        text = page.content.decode()
        assert page.status_code == 200 and "no-store" in page["Cache-Control"]
        assert "Not measured yet" in text and "Add a bill" in text
        assert "The background worker is not running" in text

    def test_shows_every_studio_with_its_storage(self, owner, no_wait, bucket, make_studio):
        alpha, _ = make_studio("alpha")
        make_studio("beta")
        bucket += [
            (f"studios/{alpha.pk}/events/e/photos/p/image.webp", 30_000),
            (f"studios/{alpha.pk}/events/e/photos/p/hq.webp", 300_000),
            (f"studios/{alpha.pk}/logo/x.webp", 5_000),
            ("something-else", 1),
        ]
        tasks.measure_hour(0)
        tasks.measure_all(0)
        response = owner.get(URL)
        rows = {row["name"]: row["bytes"] for row in response.context["studios"]}
        assert rows[alpha.name] == 335_000 and len(rows) == 2
        assert [(p["name"], p["bytes"]) for p in response.context["parts"]] == [
            ("Photos, HQ copies", 300_000),
            ("Photos, small copies", 30_000),
            ("Studio logos", 5_000),
            ("Other", 1),
        ]

    def test_shows_the_health_of_each_part(self, owner, no_wait, make_studio):
        studio, _ = make_studio("alpha")
        call_command("record_backup", "--bytes", "2500000")
        with tenancy.bypass_rls():
            Subscription.objects.filter(studio=studio).delete()
            Subscription.objects.create(
                studio=studio, status="past_due", plan=Plan.objects.get(code="studio")
            )
        TrackingSettings(disk_warning=1).save()
        health = {h["name"]: h["state"] for h in owner.get(URL).context["health"]}
        assert health == {
            "Server": "bad",
            "Database": "ok",
            "Background jobs": "bad",
            "Backup": "ok",
            "Cloudflare": "off",
            "Payments": "warn",
        }

    def test_studio_names_are_escaped(self, owner, no_wait, make_studio):
        studio, _ = make_studio("alpha")
        with tenancy.bypass_rls():
            studio.name = "<script>alert(1)</script>"
            studio.save()
        assert "<script>alert(1)" not in owner.get(URL).content.decode()

    def test_measure_now_queues_one_measurement(self, owner):
        for _ in range(2):  # pressing twice is harmless
            assert owner.post(URL).status_code == 302
        waiting = collect._rows(
            "SELECT task_name FROM procrastinate_jobs WHERE status = 'todo' "
            "AND task_name LIKE 'tracking.%%' ORDER BY 1",
            [],
        )
        assert [r["task_name"] for r in waiting] == [
            "tracking.measure_all",
            "tracking.measure_hour",
        ]


class TestIncome:
    def test_counts_active_plans_and_payments_of_this_month(self, make_studio):
        alpha, _ = make_studio("alpha")
        beta, _ = make_studio("beta")
        with tenancy.bypass_rls():
            plan = Plan.objects.get(code="studio")
            Subscription.objects.filter(studio__in=[alpha, beta]).delete()
            Subscription.objects.create(studio=alpha, status="active", plan=plan)
            Subscription.objects.create(studio=beta, status="past_due", plan=plan)
            WebhookEvent.objects.create(
                event_id="1",
                event="subscription.charged",
                processed=True,
                payload={"payload": {"payment": {"entity": {"amount": 99900}}}},
            )
            WebhookEvent.objects.create(event_id="2", event="subscription.charged", payload={})
        income = collect.income()
        assert income["monthly"] == plan.price_paise / 100
        assert income["received"] == 999
        assert (income["paying"], income["overdue"]) == (1, 1)

    def test_only_a_payment_without_a_studio_needs_attention(self):
        with tenancy.bypass_rls():
            for n, event in enumerate(
                ["payment.captured", "order.paid", "subscription.cancelled", "subscription.charged"]
            ):
                WebhookEvent.objects.create(event_id=str(n), event=event, payload={})
            WebhookEvent.objects.update(created_at=timezone.now() - timedelta(hours=2))
        assert collect.income()["stuck_webhooks"] == 1


class TestCosts:
    def test_use_inside_the_free_allowance_costs_nothing(self):
        lines = costs.r2(TrackingSettings(), date(2027, 1, 15), 9 * costs.GB, None)
        assert sum(line["usd"] for line in lines) == 0
        assert lines[1]["expected"] is None  # unknown, not zero

    def test_use_over_it_is_rounded_up_as_cloudflare_does(self):
        used = {"class_a": 600_000, "class_b": 100, "daily_bytes": {}}
        storage_, writes, reads = costs.r2(
            TrackingSettings(), date(2027, 4, 15), int(12.2 * costs.GB), used
        )
        assert storage_["usd"] == pytest.approx(3 * 0.015)
        assert writes["expected"] == 1_200_000 and writes["usd"] == 4.5
        assert reads["usd"] == 0
        assert writes["rupees"] == 405

    def test_the_month_adds_everything_up(self):
        CostItem.objects.create(name="Server", amount=1200)
        CostItem.objects.create(name="Domain", amount=1200, period="year", category="domain")
        CostItem.objects.create(name="Old", amount=9999, is_active=False)
        prices = TrackingSettings(monthly_budget=2600, payment_fee_percent=Decimal("2"))
        month = costs.month(prices, [{"rupees": 50.0}], 10_000)
        assert month["total"] == 1200 + 100 + 50 + 200
        assert month["left"] == 8450
        assert month["budget_percent"] == pytest.approx(100 * 1550 / 2600)


class TestCloudflare:
    @pytest.fixture(autouse=True)
    def ready(self, settings):
        settings.CLOUDFLARE_API_TOKEN = "test-token"
        settings.S3_ENDPOINT_INTERNAL = f"https://{ACCOUNT}.r2.cloudflarestorage.com"

    def answer(self, monkeypatch, body):
        class Response:
            def __enter__(self):
                return self

            def __exit__(self, *args):
                pass

            def read(self):
                return json.dumps(body).encode()

        sent = []

        def urlopen(request, timeout):
            sent.append(json.loads(request.data))
            return Response()

        monkeypatch.setattr("urllib.request.urlopen", urlopen)
        return sent

    def test_adds_up_requests_and_daily_peaks(self, monkeypatch):
        def size(at, bucket, n):
            return {
                "max": {"objectCount": 2, "payloadSize": n, "metadataSize": 1},
                "dimensions": {"datetime": at, "bucketName": bucket},
            }

        def requests(action, n):
            return {"sum": {"requests": n}, "dimensions": {"actionType": action}}

        account = {
            "operations": [
                requests("PutObject", 5),
                requests("GetObject", 7),
                requests("DeleteObject", 9),
            ],
            "storage": [
                size("2027-01-02T10:00:00Z", "photos", 50),
                size("2027-01-02T08:00:00Z", "photos", 80),
                size("2027-01-02T08:00:00Z", "other", 20),
            ],
        }
        sent = self.answer(monkeypatch, {"data": {"viewer": {"accounts": [account]}}})
        result = cloudflare.month_so_far()
        assert sent[0]["variables"]["account"] == ACCOUNT
        assert (result["class_a"], result["class_b"]) == (5, 7)
        assert result["daily_bytes"] == {"2027-01-02": 81 + 21}
        assert result["bytes"] == 51 + 21

    def test_a_refusal_is_reported_and_the_rest_is_still_saved(
        self, monkeypatch, bucket, owner, no_wait
    ):
        self.answer(monkeypatch, {"data": None, "errors": [{"message": "not authorized"}]})
        tasks.measure_all(0)
        saved = Snapshot.objects.get(kind="full").data
        assert saved["cloudflare_error"] == "not authorized" and "files" in saved
        text = owner.get(URL).content.decode()
        assert "Cloudflare numbers are missing: not authorized" in text
        assert "test-token" not in text

    def test_other_storage_is_not_asked_about(self, settings):
        settings.S3_ENDPOINT_INTERNAL = "http://storage:8333"
        assert not cloudflare.configured()


class TestHistoryAndBackups:
    def test_old_hours_are_removed_and_full_measurements_kept(self, no_wait):
        old = timezone.now() - timedelta(days=31)
        Snapshot.objects.create(kind="hour", at=old)
        Snapshot.objects.create(kind="full", at=old)
        tasks.measure_hour(0)
        assert Snapshot.objects.filter(kind="hour").count() == 1
        assert Snapshot.objects.filter(kind="full").count() == 1

    def test_an_old_backup_and_a_renewal_need_attention(self, owner, no_wait):
        call_command("record_backup", "--bytes", "2500000")
        assert "last database backup was" not in owner.get(URL).content.decode()
        Snapshot.objects.update(at=timezone.now() - timedelta(hours=40))
        CostItem.objects.create(
            name="Domain", amount=900, renews_on=timezone.localdate() + timedelta(days=5)
        )
        text = owner.get(URL).content.decode()
        assert "The last database backup was" in text and "Domain renews on" in text


def test_growth_needs_a_week_of_history():
    today = timezone.localdate()
    days = [(today - timedelta(days=9), (100, 5)), (today - timedelta(days=8), (120, None))]
    assert views._growth([*days, (today, (150, 9))], 0) == 30
    assert views._growth([*days, (today, (150, 9))], 1) == 4  # skips a day without a value
    assert views._growth([(today, (150, 9))], 0) is None and views._growth([], 0) is None


def test_numbers_read_the_indian_way():
    assert show.count(1234567) == "12,34,567" and show.count(None) == "–"
    assert show.rupees(-1500) == "−₹1,500"
    assert show.size(1_500_000) == "1.5 MB" and show.size(12) == "12 bytes"
    assert show.level(96) == "bad" and show.level(85) == "warn" and show.level(None) == "ok"


def test_a_chart_needs_two_points_and_handles_zeros():
    assert charts.chart("x", [("a", 1)], str) is None
    flat = charts.chart("x", [("a", 0), ("b", 0)], str)
    assert [m["y"] for m in flat["marks"]] == [charts.BOTTOM] * 2
