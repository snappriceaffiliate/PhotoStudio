"""Measures the platform: server, database, background jobs, stored files, use and income."""

import os
import re
import shutil
import time
from collections import defaultdict
from datetime import timedelta
from pathlib import Path

from django.apps import apps
from django.conf import settings
from django.contrib.sessions.models import Session
from django.db import connection
from django.db.models import Count, Max, Q, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone

from apps.accounts.models import User
from apps.audit.models import AuditEntry
from apps.billing.models import Subscription, WebhookEvent
from apps.clients.models import ClientAccess, Selection, Submission
from apps.core import storage
from apps.core.tenancy import bypass_rls
from apps.events.models import Event
from apps.photos.models import Photo
from apps.studios.models import Studio

from . import cloudflare

PROC = Path("/proc")
CGROUP = Path("/sys/fs/cgroup")


# ---- Server. Inside a container, /proc and the disk still show the whole server.


def _cpu_times() -> tuple[int, int]:
    values = [int(v) for v in (PROC / "stat").read_text().split("\n", 1)[0].split()[1:9]]
    return values[3] + values[4], sum(values)  # idle and waiting for the disk; everything


def _cpu_percent(wait: float) -> float:
    idle, total = _cpu_times()
    time.sleep(wait)
    idle_after, total_after = _cpu_times()
    spent = total_after - total
    return round(100 * (1 - (idle_after - idle) / spent), 1) if spent else 0.0


def _app_memory() -> int | None:
    try:
        return int((CGROUP / "memory.current").read_text())
    except (OSError, ValueError):
        return None


def server(wait: float = 0.25) -> dict:
    disk = shutil.disk_usage("/")
    result = {
        # Space reserved for the system counts as used: the app cannot have it.
        "disk_total": disk.total,
        "disk_free": disk.free,
        "disk_percent": round(100 * (1 - disk.free / disk.total), 1),
    }
    try:
        memory = {
            name: int(value.split()[0]) * 1024
            for name, _, value in (
                line.partition(":") for line in (PROC / "meminfo").read_text().splitlines()
            )
        }
        result |= {
            "memory_total": memory["MemTotal"],
            "memory_free": memory["MemAvailable"],
            "memory_percent": round(100 * (1 - memory["MemAvailable"] / memory["MemTotal"]), 1),
            "cpu_percent": _cpu_percent(wait),
            "cpus": os.cpu_count(),
            "load": float((PROC / "loadavg").read_text().split()[0]),
            "uptime": float((PROC / "uptime").read_text().split()[0]),
            "app_memory": _app_memory(),
        }
    except (OSError, KeyError, ValueError):
        pass  # not Linux: only the disk is known
    return result


# ---- Database


def _rows(sql: str, params=()) -> list[dict]:
    with connection.cursor() as cursor:
        cursor.execute(sql, params)
        names = [c[0] for c in cursor.description]
        return [dict(zip(names, row, strict=True)) for row in cursor.fetchall()]


def database(tables: int = 9) -> dict:
    result = _rows(
        """
        SELECT pg_database_size(current_database()) AS bytes,
               split_part(current_setting('server_version'), ' ', 1) AS version,
               current_setting('max_connections')::int AS max_connections,
               (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database())
                 AS connections,
               s.xact_commit AS commits, s.xact_rollback AS rollbacks, s.deadlocks,
               round(100.0 * s.blks_hit / nullif(s.blks_hit + s.blks_read, 0), 1)::float
                 AS cache_percent
        FROM pg_stat_database s WHERE s.datname = current_database()
        """
    )[0]
    result["tables"] = _rows(
        """
        SELECT relname AS name, n_live_tup AS rows, pg_total_relation_size(relid) AS bytes,
               pg_indexes_size(relid) AS index_bytes
        FROM pg_stat_user_tables ORDER BY 3 DESC, 1 LIMIT %s
        """,
        [tables],
    )
    return result


def jobs() -> dict:
    """The background worker: is it alive, and what is waiting or failed."""
    week = timezone.now() - timedelta(days=7)
    counts = _rows("SELECT status::text, count(*) AS n FROM procrastinate_jobs GROUP BY 1")
    by_status = {row["status"]: row["n"] for row in counts}
    return {
        "last_seen": _rows("SELECT max(last_heartbeat) AS at FROM procrastinate_workers")[0]["at"],
        "waiting": by_status.get("todo", 0),
        "running": by_status.get("doing", 0),
        "failed": _rows(
            """
            SELECT j.task_name AS name, count(*) AS n, max(e.at) AS at
            FROM procrastinate_events e JOIN procrastinate_jobs j ON j.id = e.job_id
            WHERE e.type = 'failed' AND j.status = 'failed' AND e.at >= %s
            GROUP BY 1 ORDER BY 3 DESC
            """,
            [week],
        ),
    }


# ---- Stored files

# Each kind keeps its colour (static/tracking/tracking.css), however large it is.
# The last part of a photo's key says which copy it is; see the photos, studios and market apps.
PARTS = [
    (re.compile(r"^incoming/"), "Uploads in progress"),
    (re.compile(r"/photos/[^/]+/hq\."), "Photos, HQ copies"),
    (re.compile(r"/photos/"), "Photos, small copies"),
    (re.compile(r"/designs/|/album-art/"), "Album designs"),
    (re.compile(r"/listings/"), "Studio Products"),
    (re.compile(r"/logo/"), "Studio logos"),
]
STUDIO = re.compile(r"^(?:incoming/)?studios/([0-9a-f-]{36})/")


def stored_files() -> dict:
    """Adds up the whole bucket. One request per 1,000 files, so only background jobs do this."""
    parts = defaultdict(lambda: [0, 0])
    studios = defaultdict(int)
    for key, size in storage.each_object():
        part = next((name for pattern, name in PARTS if pattern.search(key)), "Other")
        parts[part][0] += size
        parts[part][1] += 1
        if owner := STUDIO.match(key):
            studios[owner.group(1)] += size
    return {
        "bytes": sum(p[0] for p in parts.values()),
        "files": sum(p[1] for p in parts.values()),
        "parts": [
            {"name": name, "bytes": size, "files": files}
            for name, (size, files) in sorted(parts.items(), key=lambda p: -p[1][0])
        ],
        "studios": dict(studios),
    }


# ---- Use and income


def usage() -> dict:
    now = timezone.now()
    month = now - timedelta(days=30)
    with bypass_rls():
        studios = Studio.objects.aggregate(
            total=Count("pk"),
            off=Count("pk", filter=Q(is_active=False)),
            new=Count("pk", filter=Q(created_at__gte=month)),
        )
        photos = Photo.objects.aggregate(
            ready=Count("pk", filter=Q(status=Photo.Status.READY)),
            failed=Count("pk", filter=Q(status=Photo.Status.FAILED)),
            new=Count("pk", filter=Q(status=Photo.Status.READY, created_at__gte=month)),
        )
        result = {
            "studios": studios,
            "studios_working": AuditEntry.objects.filter(created_at__gte=month)
            .values("studio")
            .distinct()
            .count(),
            "people": User.objects.filter(is_active=True, studio__isnull=False).count(),
            "events": Event.objects.exclude(status=Event.Status.ARCHIVED).count(),
            "events_archived": Event.objects.filter(status=Event.Status.ARCHIVED).count(),
            "events_new": Event.objects.filter(created_at__gte=month).count(),
            "photos": photos,
            "clients": ClientAccess.objects.count(),
            "clients_seen": ClientAccess.objects.filter(last_login_at__gte=month).count(),
            "selections": Selection.objects.count(),
            "submissions": Submission.objects.count(),
            "sessions": Session.objects.filter(expire_date__gt=now).count(),
        }
        for label, name, key in (
            ("market", "Listing", "listings"),
            ("market", "Enquiry", "enquiries"),
            ("design", "AlbumDesign", "albums"),
        ):
            if apps.is_installed(f"apps.{label}"):  # not on every branch yet
                result[key] = apps.get_model(label, name).objects.count()
    return result


def photos_per_day(days: int = 30) -> list[tuple]:
    today = timezone.localdate()
    since = today - timedelta(days=days - 1)
    with bypass_rls():
        counts = dict(
            Photo.objects.filter(created_at__date__gte=since)
            .exclude(status__in=[Photo.Status.PENDING, Photo.Status.FAILED])
            .annotate(day=TruncDate("created_at"))
            .values_list("day")
            .annotate(n=Count("pk"))
        )
    return [(day, counts.get(day, 0)) for day in (since + timedelta(d) for d in range(days))]


def income() -> dict:
    now = timezone.now()
    start = timezone.localtime(now).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    with bypass_rls():
        subs = list(Subscription.objects.select_related("plan", "studio"))
        received = 0
        for payload in WebhookEvent.objects.filter(
            event="subscription.charged", created_at__gte=start
        ).values_list("payload", flat=True):
            payment = ((payload.get("payload") or {}).get("payment") or {}).get("entity") or {}
            received += payment.get("amount") or 0
        stuck = WebhookEvent.objects.filter(
            # Other events are ignored on purpose: payment copies, cancelled old subscriptions.
            event__in=["subscription.activated", "subscription.charged"],
            processed=False,
            created_at__lt=now - timedelta(hours=1),
        ).count()
    paying = [s for s in subs if s.status == Subscription.Status.ACTIVE and s.plan]
    plans = defaultdict(lambda: [0, 0])
    for s in paying:
        plans[s.plan.name][0] += 1
        plans[s.plan.name][1] += s.plan.price_paise
    trials = [
        s for s in subs if s.status == Subscription.Status.TRIALING and s.access(now).can_work
    ]
    return {
        "monthly": sum(s.plan.price_paise for s in paying) / 100,
        "received": received / 100,
        "paying": len(paying),
        "leaving": sum(s.cancel_at_period_end for s in paying),
        "trials": len(trials),
        "trials_ending": sum(
            bool(s.trial_ends_at) and s.trial_ends_at < now + timedelta(days=7) for s in trials
        ),
        "overdue": sum(s.status == Subscription.Status.PAST_DUE for s in subs),
        "ended": sum(s.access(now).state == "lapsed" for s in subs),
        "plans": [
            {"name": name, "studios": n, "monthly": paise / 100}
            for name, (n, paise) in sorted(plans.items(), key=lambda p: -p[1][1])
        ],
        "stuck_webhooks": stuck,
    }


def studios(stored: dict[str, int], limit: int = 100) -> list[dict]:
    """The studios that use the most storage first. `stored` comes from `stored_files`."""

    def per_studio(rows, **values) -> dict:
        return {row.pop("studio_id"): row for row in rows.values("studio_id").annotate(**values)}

    with bypass_rls():
        everyone = list(Studio.objects.all())
        subs = {s.studio_id: s for s in Subscription.objects.select_related("plan")}
        photos = per_studio(
            Photo.objects.filter(status=Photo.Status.READY).order_by(),
            photos=Count("pk"),
            small=Sum("preview_bytes"),
            hq=Sum("hq_bytes"),
        )
        events = per_studio(
            Event.objects.exclude(status=Event.Status.ARCHIVED).order_by(), n=Count("pk")
        )
        seen = per_studio(AuditEntry.objects.order_by(), at=Max("created_at"))
    rows = []
    for studio in everyone:
        sub, own = subs.get(studio.pk), photos.get(studio.pk, {})
        rows.append(
            {
                "id": studio.pk,
                "name": studio.name,
                "active": studio.is_active,
                "plan": sub.limits.name if sub else "",
                "state": sub.access().state.replace("_", " ") if sub else "",
                "events": events.get(studio.pk, {}).get("n", 0),
                "photos": own.get("photos", 0),
                "bytes": stored.get(str(studio.pk), (own.get("small") or 0) + (own.get("hq") or 0)),
                "seen": seen.get(studio.pk, {}).get("at"),
            }
        )
    rows.sort(key=lambda r: (-r["bytes"], r["name"].lower()))
    return rows[:limit]


# ---- What is saved


def hour() -> dict:
    s = server(wait=1)
    return {
        "cpu": s.get("cpu_percent"),
        "memory": s.get("memory_percent"),
        "disk": s["disk_percent"],
        "database": database(tables=0)["bytes"],
    }


def full() -> dict:
    result = {"files": stored_files(), "database": database(tables=0)["bytes"]}
    if cloudflare.configured():
        try:
            result["cloudflare"] = cloudflare.month_so_far()
        except cloudflare.CloudflareError as error:
            result["cloudflare_error"] = str(error)
    elif settings.CLOUDFLARE_API_TOKEN:
        result["cloudflare_error"] = "S3_ENDPOINT_INTERNAL is not a Cloudflare R2 address."
    return result
