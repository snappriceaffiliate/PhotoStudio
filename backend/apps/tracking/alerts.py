"""What needs the owner's attention, most serious first."""

from datetime import timedelta

from django.urls import reverse
from django.utils import timezone

from .models import CostItem, TrackingSettings
from .templatetags.tracking import ago

WORKER_SILENT = timedelta(minutes=5)
MEASURED = timedelta(hours=13)  # two full measurements missed


def health(prices: TrackingSettings, data: dict) -> list[dict]:
    """One line for each part of the system: ok, warn, bad or off (not set up)."""
    now = timezone.now()
    server, database, jobs = data["server"], data["database"], data["jobs"]
    backup, income, full = data["backup"], data["income"], data["full"]
    rows: list[dict] = []

    def add(name: str, state: str, text: str, anchor: str):
        words = {"ok": "Good", "warn": "Check", "bad": "Urgent", "off": "Not set up"}
        rows.append(
            {"name": name, "state": state, "word": words[state], "text": text, "anchor": anchor}
        )

    full_disk = server["disk_percent"] >= prices.disk_warning
    full_memory = server.get("memory_percent", 0) >= prices.memory_warning
    busiest = "Disk" if full_disk else "Memory" if full_memory else ""
    add(
        "Server",
        "bad" if busiest else "ok",
        f"{busiest} is nearly full" if busiest else f"{server['disk_percent']:.0f}% of disk used",
        "server",
    )
    crowded = database["connections"] >= 0.8 * database["max_connections"]
    add(
        "Database",
        "bad" if crowded else "ok",
        f"{database['connections']} of {database['max_connections']} connections",
        "database",
    )
    alive = bool(jobs["last_seen"]) and jobs["last_seen"] >= now - WORKER_SILENT
    failed = sum(row["n"] for row in jobs["failed"])
    add(
        "Background jobs",
        "bad" if not alive else "warn" if failed else "ok",
        "The worker is not running"
        if not alive
        else f"{failed} failed in 7 days"
        if failed
        else f"{jobs['waiting']} waiting",
        "server",
    )
    late = backup is not None and backup.at < now - timedelta(hours=prices.backup_hours)
    add(
        "Backup",
        "warn" if backup is None else "bad" if late else "ok",
        f"Last one {ago(backup.at)}" if backup else "None reported yet",
        "server",
    )
    broken = full.data.get("cloudflare_error") if full else None
    connected = data["cloudflare_ready"]
    add(
        "Cloudflare",
        "warn" if broken else "ok" if connected else "off",
        "Numbers are missing" if broken else "Connected" if connected else "Add a read-only token",
        "storage",
    )
    due = income["overdue"]
    add(
        "Payments",
        "bad" if income["stuck_webhooks"] else "warn" if due else "ok",
        "A payment matches no studio"
        if income["stuck_webhooks"]
        else f"{due} due"
        if due
        else "Nothing due",
        "costs",
    )
    return rows


def find(prices: TrackingSettings, data: dict) -> list[dict]:
    now = timezone.now()
    found: list[dict] = []

    def add(serious: bool, text: str, url: str = "", link: str = ""):
        found.append({"serious": serious, "text": text, "url": url, "link": link})

    server, jobs, income = data["server"], data["jobs"], data["income"]
    if server["disk_percent"] >= prices.disk_warning:
        add(True, f"The server's disk is {server['disk_percent']:.0f}% full.")
    if server.get("memory_percent", 0) >= prices.memory_warning:
        add(True, f"The server's memory is {server['memory_percent']:.0f}% used.")
    if not jobs["last_seen"] or jobs["last_seen"] < now - WORKER_SILENT:
        add(True, "The background worker is not running: emails and imports are waiting.")
    failed = sum(row["n"] for row in jobs["failed"])
    if failed:
        add(False, f"{failed} background job{'' if failed == 1 else 's'} failed in 7 days.")
    database = data["database"]
    if database["connections"] >= 0.8 * database["max_connections"]:
        add(True, "The database is close to its limit of connections.")

    backup = data["backup"]
    if backup is None:
        add(False, "No database backup has been reported yet.")
    elif backup.at < now - timedelta(hours=prices.backup_hours):
        add(True, f"The last database backup was {timezone.localtime(backup.at):%d %b, %H:%M}.")

    full = data["full"]
    if full is None or full.at < now - MEASURED:
        add(False, "Storage has not been measured recently. Press Measure now.")
    elif error := full.data.get("cloudflare_error"):
        add(False, f"Cloudflare numbers are missing: {error}")
    for line in data["r2"]:
        if (line["percent"] or 0) >= 80:
            what = "is over" if line["percent"] >= 100 else "will use over 80% of"
            add(False, f"R2 {line['name'].lower()} {what} the free allowance this month.")

    percent = data["costs"]["budget_percent"]
    if percent and percent >= 100:
        add(True, f"This month's costs are at {percent:.0f}% of your budget.")
    today = timezone.localdate()
    for item in CostItem.objects.filter(
        is_active=True, renews_on__lte=today + timedelta(days=14)
    ).order_by("renews_on"):
        when = "was due" if item.renews_on < today else "renews"
        add(
            item.renews_on < today,
            f"{item.name} {when} on {item.renews_on:%d %b %Y}.",
            reverse("admin:tracking_costitem_change", args=[item.pk]),
            "Update",
        )

    subscriptions = reverse("admin:billing_subscription_changelist")
    if income["overdue"]:
        n = income["overdue"]
        add(
            False,
            f"{n} studio{' has' if n == 1 else 's have'} a payment due.",
            f"{subscriptions}?status__exact=past_due",
            "See them",
        )
    if income["stuck_webhooks"]:
        add(
            True,
            "Razorpay reported a paid subscription that belongs to no studio.",
            f"{reverse('admin:billing_webhookevent_changelist')}?processed__exact=0",
            "See them",
        )
    found.sort(key=lambda a: not a["serious"])
    return found
