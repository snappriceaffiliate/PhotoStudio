"""Account emails. Each one is queued as a background job so requests never wait on SMTP.

Every email is described once, as a few blocks (heading, paragraphs, a button, a list...),
and `_compose` turns those into both a plain-text body and a branded HTML version that
email apps show instead. The body is a `str` carrying the HTML on `.html`, so code that
reads emails as text keeps working.
"""

from django.conf import settings
from django.db import transaction
from django.template.loader import render_to_string

from .tasks import send_email

CONTACT_EMAIL = "contact@picksnap.in"


class EmailBody(str):
    """The plain-text body of an email, with its HTML version on `.html`."""

    html: str | None = None
    reply_to: str = ""


def _compose(
    subject: str,
    *,
    heading: str,
    greeting: str = "",
    paragraphs: list[str] = (),
    items: list[tuple[str, str]] = (),
    details: list[tuple[str, str]] = (),
    button: tuple[str, str] | None = None,
    after: list[str] = (),
    note: str = "",
    eyebrow: str = "",
) -> EmailBody:
    text: list[str] = []
    if greeting:
        text.append(greeting)
    text += list(paragraphs)
    if items:
        text.append("\n".join(f"- {name}: {why}" if why else f"- {name}" for name, why in items))
    if details:
        text.append("\n".join(f"{label}: {value}" for label, value in details))
    if button:
        text.append(f"{button[0]}: {button[1]}")
    text += list(after)
    if note:
        text.append(note)

    body = EmailBody("\n\n".join(text))
    body.html = render_to_string(
        "notifications/email.html",
        {
            "subject": subject,
            "preview": (paragraphs[0] if paragraphs else heading)[:140],
            "eyebrow": eyebrow,
            "heading": heading,
            "greeting": greeting,
            "paragraphs": paragraphs,
            "items": items,
            "details": details,
            "button_label": button[0] if button else "",
            "button_url": button[1] if button else "",
            "after": after,
            "note": note,
            "app_url": settings.APP_URL,
            "logo_url": f"{settings.APP_URL}/static/email/picksnap-logo-on-dark.png",
            "contact_email": CONTACT_EMAIL,
        },
    )
    return body


def _queue(to: str, subject: str, body: str) -> None:
    html = getattr(body, "html", None)
    reply_to = getattr(body, "reply_to", "")
    extra = {"reply_to": reply_to} if reply_to else {}
    # Queue only after the surrounding transaction commits, so a rolled-back
    # signup never sends an email.
    transaction.on_commit(
        lambda: send_email.defer(to=to, subject=subject, body=str(body), html=html, **extra)
    )


def verification_email(user, token: str) -> None:
    link = f"{settings.APP_URL}/verify-email?token={token}"
    subject = "Confirm your email address"
    _queue(
        user.email,
        subject,
        _compose(
            subject,
            eyebrow=user.studio.name,
            heading="Confirm your email address",
            greeting=f"Hello {user.full_name},",
            paragraphs=[f"Confirm your email address to finish setting up {user.studio.name}."],
            button=("Confirm email address", link),
            note="The link works for 3 days. If you did not sign up, ignore this email.",
        ),
    )


def password_reset_email(user, uid: str, token: str) -> None:
    link = f"{settings.APP_URL}/reset-password?uid={uid}&token={token}"
    subject = "Reset your password"
    _queue(
        user.email,
        subject,
        _compose(
            subject,
            heading="Reset your password",
            greeting=f"Hello {user.full_name},",
            paragraphs=["Set a new password for your PickSnap account."],
            button=("Set a new password", link),
            note="The link works for 3 days. If you did not ask for this, ignore this email.",
        ),
    )


def staff_invitation_email(user, invited_by, uid: str, token: str) -> None:
    link = f"{settings.APP_URL}/reset-password?uid={uid}&token={token}&invite=1"
    subject = f"You have been added to {user.studio.name}"
    _queue(
        user.email,
        subject,
        _compose(
            subject,
            eyebrow=user.studio.name,
            heading=f"Join {user.studio.name} on PickSnap",
            greeting=f"Hello {user.full_name},",
            paragraphs=[
                f"{invited_by.full_name} added you to {user.studio.name}. "
                "Choose a password to sign in."
            ],
            button=("Choose a password", link),
            note="The link works for 3 days.",
        ),
    )


def client_invitation_email(access, password: str) -> None:
    event, studio = access.event, access.studio
    link = f"{settings.APP_URL}/gallery/login?u={access.username}"
    after = [
        f"You can choose up to {event.selection_limit} photos."
        if event.selection_limit
        else "Choose as many photos as you like."
    ]
    if event.expires_at:
        after.append(f"The gallery is open until {event.expires_at:%d %B %Y}.")
    subject = f"Your photos from {studio.name} are ready to choose"
    _queue(
        access.email,
        subject,
        _compose(
            subject,
            eyebrow=studio.name,
            heading=f"Your photos from {event.title} are ready",
            greeting=f"Hello {access.client_name},",
            paragraphs=[
                f"{studio.name} has shared the photos from {event.title}. Open the gallery, tap "
                "the photos you want printed, and submit when you are done. Your choices save "
                "as you go."
            ],
            details=[("Username", access.username), ("Password", password)],
            button=("Open the gallery", link),
            after=after,
        ),
    )


def selection_submitted_email(to: str, event, count: int, client_name: str) -> None:
    link = f"{settings.APP_URL}/events/{event.pk}"
    subject = f"{client_name} submitted their selection for {event.title}"
    _queue(
        to,
        subject,
        _compose(
            subject,
            eyebrow=event.title,
            heading=f"{client_name} picked {count} photos",
            paragraphs=[
                f"{client_name} selected {count} photos from {event.title} "
                "and submitted the selection."
            ],
            button=("See the selection", link),
        ),
    )


def reminders_due_email(owner, items) -> None:
    """Tell a studio owner which clients have not chosen their photos yet."""
    from django.utils import timezone

    now = timezone.now()
    rows = []
    for item in items:
        a = item.access
        days = (now - a.created_at).days
        why = "gallery closes tomorrow" if item.reason == "expiring" else f"shared {days} days ago"
        rows.append((f"{a.client_name}, {a.event.title}", why))
    count = len(items)
    noun = "client has" if count == 1 else "clients have"
    subject = f"{count} {noun} not chosen their photos yet"
    _queue(
        owner.email,
        subject,
        _compose(
            subject,
            eyebrow="Reminders",
            heading=f"{count} {noun} not chosen yet",
            greeting=f"Hello {owner.full_name},",
            paragraphs=[f"{count} {noun} not submitted a selection yet:"],
            items=rows,
            button=("Send reminders on WhatsApp", f"{settings.APP_URL}/reminders"),
            after=["Each reminder takes one tap."],
        ),
    )


def staff_turned_off_email(owner, members, plan_name: str) -> None:
    subject = f"Staff logins turned off for the {plan_name} plan"
    _queue(
        owner.email,
        subject,
        _compose(
            subject,
            eyebrow="Billing",
            heading="Some staff logins were turned off",
            greeting=f"Hello {owner.full_name},",
            paragraphs=[
                f"Your studio is now on the {plan_name} plan, which allows fewer people, "
                "so these logins were turned off:"
            ],
            items=[(m.full_name, m.email) for m in members],
            button=("Choose who has access", f"{settings.APP_URL}/staff"),
            after=[
                "Remove someone, then turn another person back on. "
                "Nothing they did in the studio was deleted."
            ],
        ),
    )


def _day(day) -> str:
    return f"{day.day} {day:%B %Y}"


def payment_reminder_email(booking, ask, upi_id: str) -> None:
    """Ask a client for a payment, in the studio's name. Replies go to the studio."""
    from apps.bookings.money import rupees

    studio = booking.studio
    late = ask.overdue > 0
    subject = f"Payment reminder from {studio.name}"
    details = []
    if upi_id:
        details.append(("UPI ID", upi_id))
    if studio.phone:
        details.append(("Phone", f"+{studio.phone}"))
    if studio.contact_email:
        details.append(("Email", studio.contact_email))
    body = _compose(
        subject,
        eyebrow=studio.name,
        heading=f"{rupees(ask.amount)} {'is due' if late else 'is due soon'}",
        greeting=f"Hello {booking.client_name},",
        paragraphs=[f"This is a gentle reminder from {studio.name} about your booking."],
        items=[
            (rupees(line.amount), f"{'was' if line.overdue else 'is'} due on {_day(line.due_on)}")
            for line in ask.lines
        ],
        details=details,
        after=[f"Please pay {studio.name} directly. PickSnap does not collect this payment."],
        note=f"If you have already paid, please let {studio.name} know and ignore this email.",
    )
    body.reply_to = studio.contact_email
    _queue(booking.email, subject, body)


def payment_reminders_due_email(owner, asks) -> None:
    """Tell a studio owner which clients to remind on WhatsApp today."""
    from apps.bookings.money import rupees

    count = len(asks)
    noun = "client" if count == 1 else "clients"
    subject = f"{count} payment {'reminder' if count == 1 else 'reminders'} to send"
    _queue(
        owner.email,
        subject,
        _compose(
            subject,
            eyebrow="Payments",
            heading=subject,
            greeting=f"Hello {owner.full_name},",
            paragraphs=[f"Payments are due from {count} {noun}:"],
            items=[
                (a.booking.client_name, f"{rupees(a.amount)}{', overdue' if a.overdue else ''}")
                for a in asks
            ],
            button=("Send reminders on WhatsApp", f"{settings.APP_URL}/reminders"),
            after=["Each reminder takes one tap."],
        ),
    )


def enquiry_email(owner, booking, occasion, date, venue) -> None:
    """Tell a studio owner that someone filled in the form on their public page."""
    subject = f"New enquiry from {booking.client_name}"
    details = [("WhatsApp", f"+{booking.phone}")]
    if booking.email:
        details.append(("Email", booking.email))
    if occasion:
        details.append(("For", occasion))
    if date:
        details.append(("Date", f"{date.day} {date:%B %Y}"))
    if venue:
        details.append(("Place", venue))
    body = _compose(
        subject,
        eyebrow="Your public page",
        heading=subject,
        greeting=f"Hello {owner.full_name},",
        paragraphs=[
            f"{booking.client_name} would like to know if you are free.",
            *([f"They wrote: {booking.notes}"] if booking.notes else []),
        ],
        details=details,
        button=("Open the enquiry", f"{settings.APP_URL}/clients/{booking.pk}"),
        note="Couples often ask several studios. A quick reply helps.",
    )
    body.reply_to = booking.email
    _queue(owner.email, subject, body)


def community_report_email(kind, item, reason, hidden) -> None:
    """Tell PickSnap that something in the community was reported."""
    subject = f"Community {kind} {'hidden after reports' if hidden else 'reported'}"
    _queue(
        CONTACT_EMAIL,
        subject,
        _compose(
            subject,
            heading=subject,
            paragraphs=[
                f"By {item.studio or item.member}: {item.text[:300] or '(photos only)'}",
                f"Reason given: {reason or 'none'}",
                "It is hidden until you check it. Untick Hidden and tick Approved to bring it back."
                if hidden
                else "It is still visible. Tick Hidden to remove it, or Approved if it is fine.",
            ],
            button=(f"Check the {kind}", f"{settings.APP_URL}/admin/community/{kind}/{item.pk}/"),
        ),
    )
