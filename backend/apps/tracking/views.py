"""The tracking dashboard at /admin/tracking/: superusers only, after the second login step."""

from datetime import timedelta

from django.contrib import admin, messages
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.shortcuts import redirect
from django.template.response import TemplateResponse
from django.utils import timezone
from django.views.decorators.http import require_http_methods
from procrastinate.exceptions import AlreadyEnqueued

from . import alerts, cloudflare, collect, costs, tasks
from .charts import chart
from .models import Snapshot, TrackingSettings
from .templatetags.tracking import count, percent, size


def _latest(kind: str) -> Snapshot | None:
    return Snapshot.objects.filter(kind=kind).first()


def _history() -> tuple[list, list]:
    """The last 7 days hour by hour, and the last measurement of each of the last 90 days."""
    now = timezone.now()
    hours = Snapshot.objects.filter(kind=Snapshot.Kind.HOUR, at__gte=now - timedelta(days=7))
    # Only the totals: a full measurement also lists every studio.
    full = (
        Snapshot.objects.filter(kind=Snapshot.Kind.FULL, at__gte=now - timedelta(days=90))
        .order_by("at")
        .values_list("at", "data__files__bytes", "data__database")
    )
    days = {timezone.localdate(at): (files, database) for at, files, database in full}
    return list(hours.order_by("at")), list(days.items())


def _charts(hours: list, days: list) -> dict:
    day_ago = timezone.now() - timedelta(hours=24)
    ranges = [("day", "24 hours", [h for h in hours if h.at >= day_ago]), ("week", "7 days", hours)]

    def hourly(title: str, key: str, rows: list):
        return chart(
            title,
            [(f"{timezone.localtime(h.at):%d %b, %H:%M}", h.data.get(key)) for h in rows],
            percent,
            top=100,
        )

    def daily(title: str, at: int):
        return chart(title, [(f"{d:%d %b}", v[at]) for d, v in days], size)

    return {
        "server": [
            {
                "key": key,
                "label": label,
                "charts": [
                    hourly("Processor", "cpu", rows),
                    hourly("Memory", "memory", rows),
                    hourly("Disk", "disk", rows),
                ],
            }
            for key, label, rows in ranges
        ],
        "files": daily("Stored files", 0),
        "database": daily("Database size", 1),
        "photos": chart(
            "Photos added in 30 days",
            [(f"{d:%d %b}", n) for d, n in collect.photos_per_day()],
            count,
            kind="bar",
        ),
    }


def _growth(days: list, at: int) -> int | None:
    """How much it grew since a week ago, or None while the history is shorter than that."""
    week_ago = timezone.localdate() - timedelta(days=7)
    before = [values[at] for day, values in days if day <= week_ago and values[at] is not None]
    now = days[-1][1][at] if days else None
    return now - before[-1] if before and now is not None else None


def _shares(rows: list[dict], key: str) -> list[dict]:
    total = sum(row[key] for row in rows) or 1
    return [{**row, "share": 100 * row[key] / total} for row in rows]


def gather() -> dict:
    prices = TrackingSettings.current()
    full = _latest(Snapshot.Kind.FULL)
    measured = full.data if full else {}
    files = measured.get("files") or {"bytes": 0, "files": 0, "parts": [], "studios": {}}
    usage = measured.get("cloudflare")
    income = collect.income()
    # Cloudflare's total covers every bucket of the account, as its bill does.
    r2 = costs.r2(prices, timezone.localdate(), (usage or files)["bytes"], usage)
    hours, days = _history()
    data = {
        "prices": prices,
        "server": collect.server(),
        "database": collect.database(),
        "jobs": collect.jobs(),
        "usage": collect.usage(),
        "income": income,
        "full": full,
        "files": files,
        "cloudflare": usage,
        "cloudflare_ready": cloudflare.configured(),
        "r2": r2,
        "costs": costs.month(prices, r2, income["monthly"]),
        "backup": _latest(Snapshot.Kind.BACKUP),
        "studios": collect.studios(files["studios"]),
        "charts": _charts(hours, days),
        "growth": {"files": _growth(days, 0), "database": _growth(days, 1)},
    }
    data["parts"] = _shares(files["parts"], "bytes")
    data["cost_shares"] = _shares(data["costs"]["rows"], "rupees")
    for rows in (data["studios"], data["database"]["tables"]):
        largest = max((row["bytes"] for row in rows), default=0) or 1
        for row in rows:
            row["bar"] = 100 * row["bytes"] / largest
    data["cost_percent"] = 100 * data["costs"]["total"] / (income["monthly"] or 1)
    data["r2_cost"] = sum(line["rupees"] for line in r2)
    data["health"] = alerts.health(prices, data)
    data["alerts"] = alerts.find(prices, data)
    return data


@require_http_methods(["GET", "HEAD", "POST"])
def dashboard(request):
    if not request.user.is_superuser:
        raise PermissionDenied
    if request.method == "POST":
        for task in (tasks.measure_hour, tasks.measure_all):
            try:
                with transaction.atomic():  # a refusal must not spoil the request's transaction
                    task.defer(timestamp=0)
            except AlreadyEnqueued:
                pass  # one is already waiting
        messages.info(request, "Measuring now. Reload this page in about a minute.")
        return redirect("tracking")
    context = {
        **admin.site.each_context(request),
        **gather(),
        "title": "Tracking",
        "now": timezone.now(),
    }
    return TemplateResponse(request, "admin/tracking/dashboard.html", context)
