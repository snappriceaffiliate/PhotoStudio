"""When to ask a client for a payment.

A reminder is due 3 days before a payment's date, on the day, and 3 and 7 days after. Sending,
skipping or emailing one marks that step as done. Everything a client owes by now goes in one
message, so two payments due together never mean two messages.
"""

from dataclasses import dataclass, field
from datetime import date, timedelta

from .models import Booking, PaymentReminder
from .money import stage_of, summarise

STEPS = (-3, 0, 3, 7)
# Automatic emails go out within this many days of a step. Older ones wait for the studio, so
# turning emails on, or adding an old booking, never sends a burst about past dues.
FRESH = timedelta(days=1)


@dataclass
class Line:
    due_on: date
    amount: int
    step: int
    overdue: bool
    done: bool

    @property
    def step_day(self) -> date:
        return self.due_on + timedelta(days=self.step)


@dataclass
class Ask:
    booking: Booking
    lines: list[Line] = field(default_factory=list)

    @property
    def amount(self) -> int:
        return sum(line.amount for line in self.lines)

    @property
    def overdue(self) -> int:
        return sum(line.amount for line in self.lines if line.overdue)

    @property
    def waiting(self) -> list[Line]:
        return [line for line in self.lines if not line.done]

    def data(self) -> dict:
        return {
            "amount": self.amount,
            "overdue": self.overdue,
            "lines": [
                {"due_on": x.due_on, "amount": x.amount, "overdue": x.overdue} for x in self.lines
            ],
        }


def make_ask(booking: Booking, today: date) -> Ask | None:
    """What this client should pay about now, or None. Uses the prefetched rows."""
    if stage_of(booking) in (Booking.Stage.ENQUIRY, Booking.Stage.CANCELLED):
        return None
    owed: dict[date, int] = {}
    for item in summarise(booking, today)["plan"]:
        if item["remaining"] and item["due_on"] + timedelta(days=STEPS[0]) <= today:
            owed[item["due_on"]] = owed.get(item["due_on"], 0) + item["remaining"]
    if not owed:
        return None
    reached: dict[date, int] = {}
    for r in booking.reminders.all():
        if r.due_on is not None:
            reached[r.due_on] = max(reached.get(r.due_on, STEPS[0] - 1), r.step)
    lines = []
    for due_on, amount in sorted(owed.items()):
        step = max(s for s in STEPS if due_on + timedelta(days=s) <= today)
        done = reached.get(due_on, STEPS[0] - 1) >= step
        lines.append(Line(due_on, amount, step, due_on < today, done))
    return Ask(booking, lines)


def due_asks(bookings, today: date) -> list[Ask]:
    """Reminders to send now, the longest overdue first."""
    asks = [make_ask(b, today) for b in bookings if not b.reminders_paused]
    return sorted((a for a in asks if a and a.waiting), key=lambda a: a.lines[0].due_on)


def mark(booking: Booking, channel: str, today: date) -> None:
    """Record a reminder against every step it covers, or on its own when none was waiting."""
    ask = make_ask(booking, today)
    waiting = ask.waiting if ask else []
    rows = [
        PaymentReminder(
            studio_id=booking.studio_id,
            booking=booking,
            channel=channel,
            due_on=line.due_on,
            step=line.step,
        )
        for line in waiting
    ]
    if not rows and channel != PaymentReminder.Channel.SKIPPED:
        rows = [PaymentReminder(studio_id=booking.studio_id, booking=booking, channel=channel)]
    PaymentReminder.objects.bulk_create(rows)
