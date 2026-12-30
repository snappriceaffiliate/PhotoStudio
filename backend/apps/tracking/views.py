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
    def hourly(title: str, key: str):
        return chart(
            title,
            [(f"{timezone.localtime(h.at):%d %b, %H:%M}", h.data.get(key)) for h in hours],
            percent,
            top=100,
        )

    return {
        "cpu": hourly("Processor, last 7 days", "cpu"),
        "memory": hourly("Memory, last 7 days", "memory"),
        "disk": hourly("Disk, last 7 days", "disk"),
        "files": chart("Stored files, by day", [(f"{d:%d %b}", v[0]) for d, v in days], size),
        "database": chart("Database size, by day", [(f"{d:%d %b}", v[1]) for d, v in days], size),
        "photos": chart(
            "Photos added, last 30 days",
            [(f"{d:%d %b}", n) for d, n in collect.photos_per_day()],
            count,
            kind="bar",
        ),
    }


def gather() -> dict:
    prices = TrackingSettings.current()
    full = _latest(Snapshot.Kind.FULL)
    measured = full.data if full else {}
    files = measured.get("files") or {"bytes": 0, "files": 0, "parts": [], "studios": {}}
    usage = measured.get("cloudflare")
    income = collect.income()
    # Cloudflare's total covers every bucket of the account, as its bill does.
    r2 = costs.r2(prices, timezone.localdate(), (usage or files)["bytes"], usage)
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
        "charts": _charts(*_history()),
    }
    most = max((p["bytes"] for p in files["parts"]), default=0) or 1
    data["parts"] = [{**p, "share": 100 * p["bytes"] / most} for p in files["parts"]]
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
