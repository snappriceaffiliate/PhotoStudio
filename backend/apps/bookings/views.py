"""The studio's client list: bookings, their functions, payment plan, payments and stage.

Amounts are shown only to the owner and to staff the owner allowed (User.sees_payments).
Everyone else gets `money: null` and cannot change a price, plan or payment.
"""

from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsStudioMember, IsStudioOwner, require_verified_email
from apps.audit.models import record
from apps.billing import entitlements
from apps.events.models import Event

from .models import (
    Booking,
    Function,
    Instalment,
    PaymentReminder,
    PaymentSettings,
    ReceiptCounter,
)
from .money import ORDER, SOON, gallery_stage, rupees, stage_of, summarise
from .reminders import due_asks, make_ask, mark
from .serializers import (
    BookingSerializer,
    FunctionSerializer,
    InstalmentSerializer,
    PaymentSerializer,
    PaymentSettingsSerializer,
)

Stage = Booking.Stage


class SeesPayments(IsStudioMember):
    message = "Ask the studio owner to let you see payments."

    def has_permission(self, request, view):
        return super().has_permission(request, view) and request.user.sees_payments


def bookings(request):
    return (
        Booking.objects.for_studio(request.studio_id)
        .select_related("event", "event__submission")
        .prefetch_related("functions", "instalments", "payments", "reminders")
    )


def get_booking(request, pk) -> Booking:
    booking = bookings(request).filter(pk=pk).first()
    if booking is None:
        raise NotFound()
    return booking


def lock_booking(request, pk) -> Booking:
    """Hold the row, so two payments at the same moment cannot go over the total."""
    if not (
        Booking.objects.for_studio(request.studio_id).select_for_update().filter(pk=pk).first()
    ):
        raise NotFound()
    return get_booking(request, pk)


def data(request, booking: Booking, full: bool = True) -> dict:
    event = booking.event
    sees = request.user.sees_payments
    out = {
        "id": booking.pk,
        "client_name": booking.client_name,
        "phone": booking.phone,
        "package": booking.package,
        "stage": stage_of(booking),
        "gallery_stage": gallery_stage(event),
        "functions": FunctionSerializer(booking.functions.all(), many=True).data,
        "event": {"id": event.pk, "title": event.title, "status": event.status} if event else None,
        "money": summarise(booking, timezone.localdate()) if sees else None,
        "source": booking.source,
        "created_at": booking.created_at,
    }
    if full:
        out |= {
            "other_phone": booking.other_phone,
            "email": booking.email,
            "notes": booking.notes,
            "payments": PaymentSerializer(booking.payments.all(), many=True).data if sees else None,
            "reminders": reminder_state(booking) if sees else None,
        }
    return out


def reminder_state(booking: Booking) -> dict:
    ask = make_ask(booking, timezone.localdate())
    return {
        "paused": booking.reminders_paused,
        "ask": ask.data() if ask else None,
        "sent": [
            {"id": r.pk, "channel": r.channel, "at": r.created_at} for r in booking.reminders.all()
        ][:5],
    }


def overview(request, rows: list[dict]) -> dict:
    """The top of the Clients page: the week ahead, money to collect, who has yet to choose."""
    today = timezone.localdate()
    week = [
        {
            "booking": r["id"],
            "client_name": r["client_name"],
            **{k: f[k] for k in ("name", "date", "venue")},
        }
        for r in rows
        if r["stage"] not in (Stage.CANCELLED, Stage.ENQUIRY)
        for f in r["functions"]
        if f["date"] and str(today) <= f["date"] <= str(today + timedelta(days=6))
    ]
    waiting = [r for r in rows if r["stage"] == Stage.SHARED and r["gallery_stage"] == Stage.SHARED]
    out = {
        "week": sorted(week, key=lambda f: f["date"]),
        "waiting_for_selection": len(waiting),
        "money": None,
    }
    if request.user.sees_payments:
        money = [r["money"] for r in rows if r["stage"] not in (Stage.CANCELLED, Stage.ENQUIRY)]
        out["money"] = {
            "to_collect": sum(m["balance"] for m in money),
            "overdue": sum(m["overdue"] for m in money),
            "overdue_clients": sum(1 for m in money if m["overdue"]),
            "due_soon": sum(m["due_soon"] for m in money),
            "due_soon_days": SOON.days,
        }
    return out


def save_functions(booking: Booking, functions: list[dict]) -> None:
    booking.functions.all().delete()
    Function.objects.bulk_create(
        Function(studio_id=booking.studio_id, booking=booking, position=i, **f)
        for i, f in enumerate(functions)
    )


class BookingsView(APIView):
    permission_classes = [IsStudioMember]

    def get(self, request):
        found = list(bookings(request))
        rows = [data(request, b, full=False) for b in found]
        top = overview(request, rows)
        if top["money"]:
            top["money"]["reminders_due"] = len(due_asks(found, timezone.localdate()))
        return Response({"overview": top, "results": rows})

    def post(self, request):
        entitlements.require_can_work(request.studio_id)
        form = BookingSerializer(data=request.data)
        form.is_valid(raise_exception=True)
        fields = form.validated_data
        functions = fields.pop("functions", [])
        if "price" in fields and not request.user.sees_payments:
            raise PermissionDenied(SeesPayments.message)
        with transaction.atomic():
            booking = Booking.objects.create(
                studio_id=request.studio_id, created_by=request.user, **fields
            )
            save_functions(booking, functions)
            record(request, "booking.created", detail=booking.client_name)
        return Response(data(request, get_booking(request, booking.pk)), status=201)


class BookingView(APIView):
    permission_classes = [IsStudioMember]

    def get(self, request, pk):
        return Response(data(request, get_booking(request, pk)))

    @transaction.atomic
    def patch(self, request, pk):
        booking = lock_booking(request, pk)
        form = BookingSerializer(booking, data=request.data, partial=True)
        form.is_valid(raise_exception=True)
        fields = form.validated_data
        functions = fields.pop("functions", None)
        if "price" in fields:
            if not request.user.sees_payments:
                raise PermissionDenied(SeesPayments.message)
            self._check_price(booking, fields["price"] or 0)
        if "stage" in fields:
            self._check_stage(booking, fields["stage"])
        before = stage_of(booking)
        for name, value in fields.items():
            setattr(booking, name, value)
        booking.save()
        if functions is not None:
            save_functions(booking, functions)
        after = stage_of(booking)
        if after != before:
            record(
                request,
                "booking.stage",
                detail=f"{booking.client_name}: {Stage(before).label} to {Stage(after).label}",
            )
        if set(fields) - {"stage"} or functions is not None:
            record(request, "booking.changed", detail=booking.client_name)
        return Response(data(request, get_booking(request, pk)))

    @staticmethod
    def _check_price(booking, price: int) -> None:
        money = summarise(booking, timezone.localdate())
        planned = sum(i["amount"] for i in money["plan"])
        if price < money["paid"]:
            raise ValidationError(
                {"price": [f"The client has already paid {rupees(money['paid'])}."]}
            )
        if price < planned:
            raise ValidationError(
                {
                    "price": [
                        f"The payment plan adds up to {rupees(planned)}. Change the plan first."
                    ]
                }
            )

    @staticmethod
    def _check_stage(booking, stage: str) -> None:
        seen = gallery_stage(booking.event)
        if stage != Stage.CANCELLED and seen and ORDER.index(stage) < ORDER.index(seen):
            raise ValidationError(
                {
                    "stage": [
                        f"The gallery already shows “{Stage(seen).label}”, so the status "
                        "cannot go back before that."
                    ]
                }
            )

    @transaction.atomic
    def delete(self, request, pk):
        if not request.user.is_owner:
            raise PermissionDenied("Only the studio owner can delete a client.")
        booking = lock_booking(request, pk)
        record(
            request,
            "booking.deleted",
            detail=f"{booking.client_name} ({len(booking.payments.all())} payments)",
        )
        booking.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class PlanView(APIView):
    """PUT the whole payment plan: [{label, amount, due_on}]."""

    permission_classes = [SeesPayments]

    @transaction.atomic
    def put(self, request, pk):
        booking = lock_booking(request, pk)
        items = request.data.get("plan") if isinstance(request.data, dict) else None
        form = InstalmentSerializer(data=items, many=True)
        form.is_valid(raise_exception=True)
        rows = form.validated_data
        if len(rows) > Instalment.MAX_PER_BOOKING:
            raise ValidationError(
                {"detail": f"A payment plan can have up to {Instalment.MAX_PER_BOOKING} dates."}
            )
        total = sum(r["amount"] for r in rows)
        if total > (booking.price or 0):
            raise ValidationError(
                {
                    "detail": f"The plan adds up to {rupees(total)}, more than the total price"
                    f" of {rupees(booking.price)}."
                    if booking.price
                    else "Add the total price first."
                }
            )
        booking.instalments.all().delete()
        Instalment.objects.bulk_create(
            Instalment(studio_id=booking.studio_id, booking=booking, position=i, **r)
            for i, r in enumerate(rows)
        )
        record(request, "booking.plan", detail=f"{booking.client_name}: {len(rows)} dates")
        return Response(data(request, get_booking(request, pk)))


class PaymentsView(APIView):
    permission_classes = [SeesPayments]

    @transaction.atomic
    def post(self, request, pk):
        booking = lock_booking(request, pk)
        form = PaymentSerializer(data=request.data)
        form.is_valid(raise_exception=True)
        amount = form.validated_data["amount"]
        if booking.price is None:
            raise ValidationError({"amount": ["Add the total price first."]})
        balance = summarise(booking, timezone.localdate())["balance"]
        if amount > balance:
            raise ValidationError(
                {
                    "amount": [
                        f"The balance is {rupees(balance)}. If the client agreed to pay more, "
                        "change the total price first."
                        if balance
                        else "This client has paid in full."
                    ]
                }
            )
        payment = form.save(
            studio_id=request.studio_id,
            booking=booking,
            receipt_no=ReceiptCounter.next_for(request.studio_id),
            recorded_by=request.user,
        )
        if booking.stage == Stage.ENQUIRY:  # an advance confirms the booking
            Booking.objects.filter(pk=pk).update(stage=Stage.BOOKED)
        record(
            request,
            "payment.recorded",
            detail=f"{booking.client_name}: {rupees(amount)}, receipt {payment.receipt_no}",
        )
        return Response(data(request, get_booking(request, pk)), status=201)


class PaymentCancelView(APIView):
    permission_classes = [SeesPayments]

    @transaction.atomic
    def post(self, request, pk, payment_id):
        booking = lock_booking(request, pk)
        payment = booking.payments.filter(pk=payment_id).first()
        if payment is None:
            raise NotFound()
        if payment.cancelled_at is None:
            payment.cancelled_at = timezone.now()
            payment.save(update_fields=["cancelled_at", "updated_at"])
            record(
                request,
                "payment.cancelled",
                detail=f"{booking.client_name}: {rupees(payment.amount)}, "
                f"receipt {payment.receipt_no}",
            )
        return Response(data(request, get_booking(request, pk)))


class BookingEventView(APIView):
    """POST {event: id} links an event; POST {} creates one. DELETE unlinks it."""

    permission_classes = [IsStudioMember]

    @transaction.atomic
    def post(self, request, pk):
        booking = lock_booking(request, pk)
        if booking.event_id:
            raise ValidationError({"detail": "This client already has a photo event."})
        event_id = request.data.get("event")
        if event_id:
            event = self._existing(request, event_id)
        else:
            entitlements.check_event_limit(request.studio_id)
            dates = [f.date for f in booking.functions.all() if f.date]
            event = Event.objects.create(
                studio_id=request.studio_id,
                title=booking.client_name,
                event_date=min(dates) if dates else None,
                created_by=request.user,
            )
        booking.event = event
        booking.save(update_fields=["event", "updated_at"])
        record(request, "booking.event", event, booking.client_name)
        return Response(data(request, get_booking(request, pk)), status=201)

    @staticmethod
    def _existing(request, event_id) -> Event:
        from django.core.exceptions import ValidationError as BadId

        try:
            event = Event.objects.for_studio(request.studio_id).filter(pk=event_id).first()
        except (BadId, ValueError, TypeError):
            event = None
        if event is None:
            raise ValidationError({"event": ["Choose one of your events."]})
        if Booking.objects.for_studio(request.studio_id).filter(event=event).exists():
            raise ValidationError({"event": ["That event belongs to another client."]})
        return event

    @transaction.atomic
    def delete(self, request, pk):
        booking = lock_booking(request, pk)
        booking.event = None
        booking.save(update_fields=["event", "updated_at"])
        return Response(data(request, get_booking(request, pk)))


class PaymentRemindersView(APIView):
    """GET: clients to ask for a payment now, with the studio's UPI ID for the message."""

    permission_classes = [SeesPayments]

    def get(self, request):
        asks = due_asks(bookings(request), timezone.localdate())
        return Response(
            {
                "upi_id": PaymentSettings.for_studio(request.studio_id).upi_id,
                "results": [
                    {
                        "id": a.booking.pk,
                        "client_name": a.booking.client_name,
                        "phone": a.booking.phone,
                        **a.data(),
                    }
                    for a in asks
                ],
            }
        )


class BookingRemindedView(APIView):
    """POST {channel: whatsapp or skipped}: the studio sent, or skipped, this reminder.
    PATCH {paused}: stop or restart reminders for this client."""

    permission_classes = [SeesPayments]

    @transaction.atomic
    def post(self, request, pk):
        booking = lock_booking(request, pk)
        channel = request.data.get("channel")
        if channel not in (PaymentReminder.Channel.WHATSAPP, PaymentReminder.Channel.SKIPPED):
            raise ValidationError({"channel": ["Choose whatsapp or skipped."]})
        mark(booking, channel, timezone.localdate())
        record(request, f"payment.reminder_{channel}", detail=booking.client_name)
        return Response(data(request, get_booking(request, pk)))

    @transaction.atomic
    def patch(self, request, pk):
        booking = lock_booking(request, pk)
        paused = request.data.get("paused")
        if not isinstance(paused, bool):
            raise ValidationError({"paused": ["Send true or false."]})
        if paused != booking.reminders_paused:
            Booking.objects.filter(pk=pk).update(reminders_paused=paused)
            record(
                request,
                "payment.reminders_paused" if paused else "payment.reminders_on",
                detail=booking.client_name,
            )
        return Response(data(request, get_booking(request, pk)))


class PaymentSettingsView(APIView):
    """The studio's UPI ID and automatic reminder emails. Anyone who sees payments may read
    it; only the owner may change it, because clients send money to that UPI ID."""

    def get_permissions(self):
        return [IsStudioOwner() if self.request.method == "PATCH" else SeesPayments()]

    def _data(self, request, row):
        limits = entitlements.limits_for(request.studio_id)
        return {
            "upi_id": row.upi_id,
            "email_clients": row.email_clients,
            "email_allowed": limits.payment_reminders,
        }

    def get(self, request):
        return Response(self._data(request, PaymentSettings.for_studio(request.studio_id)))

    @transaction.atomic
    def patch(self, request):
        row = PaymentSettings.for_studio(request.studio_id)
        before = (row.upi_id, row.email_clients)
        form = PaymentSettingsSerializer(row, data=request.data, partial=True)
        form.is_valid(raise_exception=True)
        if form.validated_data.get("email_clients") and not row.email_clients:
            require_verified_email(request.user)
            entitlements.require_payment_reminders(request.studio_id)
        row = form.save()
        if row.upi_id != before[0]:
            record(request, "studio.upi_id", detail=row.upi_id or "removed")
        if row.email_clients != before[1]:
            record(request, "studio.payment_emails", detail="on" if row.email_clients else "off")
        return Response(self._data(request, row))
