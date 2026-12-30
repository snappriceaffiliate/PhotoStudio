from django import template
from django.utils import timezone

register = template.Library()


@register.filter
def count(value) -> str:
    """12,34,567: grouped the Indian way."""
    if value is None or value == "":
        return "–"
    digits = f"{abs(round(value))}"
    head, tail = digits[:-3], digits[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return ("−" if round(value) < 0 else "") + ",".join([*groups, tail])


@register.filter
def rupees(value) -> str:
    if value is None or value == "":
        return "–"
    text = count(value)
    return f"−₹{text[1:]}" if text.startswith("−") else f"₹{text}"


@register.filter
def size(value) -> str:
    """Decimal units, as Cloudflare and disk makers count."""
    if value is None or value == "":
        return "–"
    value = float(value)
    for unit in ("bytes", "KB", "MB", "GB"):
        if value < 1000:
            return (
                f"{value:.0f} {unit}" if value >= 100 or unit == "bytes" else f"{value:.1f} {unit}"
            )
        value /= 1000
    return f"{value:.1f} TB"


@register.filter
def amount(value, kind: str) -> str:
    return size(value) if kind == "bytes" else count(value)


@register.filter
def percent(value) -> str:
    if value is None or value == "":
        return "–"
    return "<1%" if 0 < value < 1 else f"{value:.0f}%"


@register.filter
def bar(value) -> str:
    """A meter's width for CSS, whatever the language's decimal sign."""
    return f"{min(100.0, max(0.0, float(value or 0))):.1f}"


@register.filter
def level(value, warn=80) -> str:
    value = value or 0
    return "bad" if value >= max(95, float(warn)) else "warn" if value >= float(warn) else "ok"


@register.filter
def ago(at) -> str:
    if not at:  # nothing yet; a missing value reaches filters as ""
        return "never"
    seconds = (timezone.now() - at).total_seconds()
    for limit, step, name in ((3600, 60, "minute"), (86400, 3600, "hour"), (1e12, 86400, "day")):
        if seconds < limit:
            n = int(seconds // step)
            if n == 0:
                return "just now"
            return f"{n} {name}{'' if n == 1 else 's'} ago"
    return ""


@register.filter
def duration(seconds) -> str:
    if not seconds:
        return "–"
    days, hours = int(seconds // 86400), int(seconds % 86400 // 3600)
    return f"{days} days" if days > 1 else f"{hours + 24 * days} hours"


COLOURS = {
    "Photos, HQ copies": 1,
    "Photos, small copies": 2,
    "Album designs": 3,
    "Studio Products": 4,
    "Studio logos": 5,
}


@register.filter
def kind_colour(name) -> str:
    """A kind of file keeps its colour, whatever its place in the list."""
    return f"c{COLOURS.get(name, 0)}"


@register.filter
def place_colour(place) -> str:
    return f"c{place if place <= 5 else 0}"


@register.filter
def signed_size(value) -> str:
    return f"{'−' if value < 0 else '+'}{size(abs(value))}"


@register.filter
def initials(name) -> str:
    words = [w for w in str(name).split() if w[0].isalnum()]
    return "".join(w[0] for w in words[:2]).upper() or "?"


@register.filter
def state_level(studio) -> str:
    if not studio["active"] or not studio["state"]:
        return "off"
    return {"active": "ok", "trial": "info", "lapsed": "bad"}.get(studio["state"], "warn")


@register.filter
def state_word(studio) -> str:
    words = {"": "No plan", "lapsed": "Ended"}
    return words.get(studio["state"], studio["state"].capitalize())
