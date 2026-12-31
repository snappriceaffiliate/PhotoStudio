import logging
from collections import defaultdict

from django.db import transaction
from django.utils import timezone
from procrastinate.contrib.django import app

from apps.accounts.models import User
from apps.billing import entitlements
from apps.core.tenancy import bypass_rls
from apps.notifications import emails

from .models import Booking, PaymentReminder, PaymentSettings
from .reminders import FRESH, due_asks, mark

log = logging.getLogger(__name__)
MAX_EMAILS_A_DAY = 50  # per studio, so an account cannot be used to send bulk mail
ROWS = ("instalments", "payments", "reminders")


@app.periodic(cron="45 4 * * *")  # every morning at 04:45 UTC (10:15 in India)
@app.task(name="bookings.remind_payments", queueing_lock="bookings.remind_payments")
def remind_payments(timestamp: int) -> int:
    """Email clients whose studio turned that on, then tell owners who is left to remind."""
    today = timezone.localdate()
    sent = 0
    with bypass_rls():
        by_studio = defaultdict(list)
        unpaid = (
            Booking.objects.filter(
                reminders_paused=False, studio__is_active=True, instalments__isnull=False
            )
            .distinct()
            .select_related("studio", "event", "event__submission")
            .prefetch_related(*ROWS)
        )
        for ask in due_asks(unpaid, today):
            by_studio[ask.booking.studio_id].append(ask)
        for studio_id, asks in by_studio.items():
            try:
                sent += _studio(studio_id, asks, today)
            except Exception:  # one studio's problem must not stop the others' reminders
                log.exception("Payment reminders failed for studio %s", studio_id)
    return sent


def _studio(studio_id, asks, today) -> int:
    if not entitlements.access_for(studio_id).can_work:
        return 0
    settings = PaymentSettings.for_studio(studio_id)
    automatic = settings.email_clients and entitlements.limits_for(studio_id).payment_reminders
    sent, left = 0, []
    for ask in asks:
        # Only what reached its reminder day just now; older ones stay on the studio's list.
        if not any(line.step_day >= today - FRESH for line in ask.waiting):
            continue
        if automatic and ask.booking.email and sent < MAX_EMAILS_A_DAY:
            sent += _email(ask.booking.pk, settings.upi_id, today)
        elif any(line.step_day == today for line in ask.waiting):  # once, on the day
            left.append(ask)
    if left:
        owners = User.objects.filter(studio_id=studio_id, role=User.Role.OWNER, is_active=True)
        for owner in owners:
            emails.payment_reminders_due_email(owner, left)
            sent += 1
    return sent


def _email(booking_id, upi_id: str, today) -> int:
    """Check again with the booking locked: it may have been paid or reminded a moment ago."""
    with transaction.atomic():
        Booking.objects.select_for_update().get(pk=booking_id)
        booking = (
            Booking.objects.select_related("studio", "event", "event__submission")
            .prefetch_related(*ROWS)
            .get(pk=booking_id)
        )
        asks = due_asks([booking], today)
        if not asks or not booking.email:
            return 0
        emails.payment_reminder_email(booking, asks[0], upi_id)
        mark(booking, PaymentReminder.Channel.EMAIL, today)
    return 1
