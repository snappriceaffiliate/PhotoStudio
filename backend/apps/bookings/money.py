"""What a booking's stage is and what is paid, due and overdue, worked out in one place."""

from datetime import date, timedelta

from apps.events.models import Event

from .models import Booking

S = Booking.Stage
ORDER = [S.ENQUIRY, S.BOOKED, S.SHOT, S.SHARED, S.SELECTED, S.ALBUM, S.DELIVERED]
SOON = timedelta(days=7)


def rupees(amount: int) -> str:
    """12,34,567 grouping, as amounts are written in India."""
    head, tail = str(amount)[:-3], str(amount)[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return "₹" + ",".join([*groups, tail])


def gallery_stage(event: Event | None) -> str | None:
    """How far the photo gallery has got: shared with the client, or selection received."""
    if event is None:
        return None
    if hasattr(event, "submission"):
        return S.SELECTED
    if event.status == Event.Status.SHARED:
        return S.SHARED
    return None


def stage_of(booking: Booking) -> str:
    """The further on of what the studio set and what the gallery shows."""
    if booking.stage == S.CANCELLED:
        return S.CANCELLED
    seen = gallery_stage(booking.event)
    if seen and ORDER.index(seen) > ORDER.index(booking.stage):
        return seen
    return booking.stage


def summarise(booking: Booking, today: date) -> dict:
    """Payments fill the instalments in date order. Uses the prefetched rows."""
    paid = sum(p.amount for p in booking.payments.all() if p.cancelled_at is None)
    price = booking.price or 0
    left = paid
    plan, overdue, due_soon, next_due = [], 0, 0, None
    for item in booking.instalments.all():
        covered = min(left, item.amount)
        left -= covered
        remaining = item.amount - covered
        late = remaining > 0 and item.due_on < today
        if late:
            overdue += remaining
        elif remaining and item.due_on <= today + SOON:
            due_soon += remaining
        if remaining and next_due is None:
            next_due = {"label": item.label, "amount": remaining, "due_on": item.due_on}
        plan.append(
            {
                "id": item.pk,
                "label": item.label,
                "amount": item.amount,
                "due_on": item.due_on,
                "remaining": remaining,
                "state": "paid" if not remaining else "overdue" if late else "due",
            }
        )
    return {
        "price": booking.price,
        "paid": paid,
        "balance": max(price - paid, 0),
        "overdue": overdue,
        "due_soon": due_soon,
        "next_due": next_due,
        "plan": plan,
        "unplanned": max(price - sum(i["amount"] for i in plan), 0),
    }
