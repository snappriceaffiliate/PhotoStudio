"""What the platform costs in a month, from measured use and the prices in the admin.

Cloudflare's rules (developers.cloudflare.com/r2/pricing): storage is the average of each day's
highest size; every kind of use is rounded up to the next whole GB or million after the free part.
"""

import calendar
import math
from datetime import date

from .models import CostItem, TrackingSettings

GB = 1_000_000_000
MILLION = 1_000_000


def _billed(used: float, free: float, unit: float, price) -> float:
    return math.ceil(max(0.0, used - free) / unit) * float(price)


def r2(prices: TrackingSettings, today: date, bytes_now: int, usage: dict | None) -> list[dict]:
    """Each line: used so far, expected by the end of the month, the free part and the cost."""
    days = calendar.monthrange(today.year, today.month)[1]
    past = {date.fromisoformat(d): n for d, n in (usage or {}).get("daily_bytes", {}).items()}
    # Days without a measurement count with today's size.
    average = sum(past.get(today.replace(day=d), bytes_now) for d in range(1, days + 1)) / days
    lines = [
        {
            "name": "Storage",
            "kind": "bytes",
            "used": bytes_now,
            "expected": average,
            "free": prices.r2_free_gb * GB,
            "usd": _billed(average, prices.r2_free_gb * GB, GB, prices.r2_storage_usd),
        }
    ]
    for name, key, free, price in (
        ("Writes and lists (Class A)", "class_a", prices.r2_free_class_a, prices.r2_class_a_usd),
        ("Reads (Class B)", "class_b", prices.r2_free_class_b, prices.r2_class_b_usd),
    ):
        used = usage.get(key) if usage else None
        expected = used * days / today.day if used is not None else None
        lines.append(
            {
                "name": name,
                "kind": "count",
                "used": used,
                "expected": expected,
                "free": free,
                "usd": _billed(expected or 0, free, MILLION, price),
            }
        )
    for line in lines:
        line["percent"] = (
            None if line["expected"] is None else 100 * line["expected"] / max(line["free"], 1)
        )
        line["rupees"] = line["usd"] * float(prices.usd_rate)
    return lines


def month(prices: TrackingSettings, r2_lines: list[dict], monthly_income: float) -> dict:
    rows = [
        {
            "name": item.name,
            "from": item.get_category_display(),
            "rupees": float(item.monthly),
            "yearly": item.period == CostItem.Period.YEAR,
            "renews_on": item.renews_on,
            "id": item.pk,
        }
        for item in CostItem.objects.filter(is_active=True)
    ]
    entered = bool(rows)
    rows.append(
        {
            "name": "Cloudflare R2",
            "from": "Worked out from use",
            "rupees": sum(line["rupees"] for line in r2_lines),
        }
    )
    rows.append(
        {
            "name": "Razorpay fees",
            "from": f"{prices.payment_fee_percent.normalize():f}% of income",
            "rupees": monthly_income * float(prices.payment_fee_percent) / 100,
        }
    )
    total = sum(row["rupees"] for row in rows)
    return {
        "rows": rows,
        "total": total,
        "entered": entered,
        "left": monthly_income - total,
        "budget": prices.monthly_budget,
        "budget_percent": 100 * total / prices.monthly_budget if prices.monthly_budget else None,
    }
