"""A studio's clients: one booking per wedding or shoot, its functions and its money.

Amounts are whole rupees. PickSnap never holds this money; the studio records what it was
paid. Payments are cancelled, never deleted, so receipt numbers stay trustworthy.
"""

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from apps.core.models import TenantModel

MAX_RUPEES = 100_000_000
RUPEES = [MinValueValidator(1), MaxValueValidator(MAX_RUPEES)]


class Booking(TenantModel):
    class Stage(models.TextChoices):
        ENQUIRY = "enquiry", "Enquiry"
        BOOKED = "booked", "Booked"
        SHOT = "shot", "Shot"
        SHARED = "shared", "Photos shared"
        SELECTED = "selected", "Selection received"
        ALBUM = "album", "Album"
        DELIVERED = "delivered", "Delivered"
        CANCELLED = "cancelled", "Cancelled"

    class Source(models.TextChoices):
        STUDIO = "studio", "Added by the studio"
        PAGE = "page", "Enquiry from the public page"

    client_name = models.CharField(max_length=150)
    phone = models.CharField(max_length=16, blank=True, help_text="Digits with country code.")
    other_phone = models.CharField(max_length=16, blank=True)
    email = models.EmailField(blank=True)
    package = models.CharField(max_length=200, blank=True)
    price = models.PositiveIntegerField(null=True, blank=True, validators=RUPEES)
    notes = models.TextField(max_length=3000, blank=True)
    # What the studio last set. The gallery can move a booking further on; see money.stage_of.
    stage = models.CharField(max_length=10, choices=Stage.choices, default=Stage.ENQUIRY)
    event = models.OneToOneField(
        "events.Event", null=True, blank=True, on_delete=models.SET_NULL, related_name="booking"
    )
    reminders_paused = models.BooleanField(default=False)
    source = models.CharField(max_length=6, choices=Source.choices, default=Source.STUDIO)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["studio", "-created_at"], name="booking_studio_recent")]

    def __str__(self) -> str:
        return self.client_name


class Function(TenantModel):
    """One day of the booking: haldi, muhurtham, reception."""

    MAX_PER_BOOKING = 20

    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="functions")
    name = models.CharField(max_length=120)
    date = models.DateField(null=True, blank=True)
    venue = models.CharField(max_length=200, blank=True)
    position = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = [models.F("date").asc(nulls_last=True), "position"]
        indexes = [models.Index(fields=["studio", "date"], name="function_studio_date")]

    def __str__(self) -> str:
        return self.name


class Instalment(TenantModel):
    """An amount the client agreed to pay by a date. Payments fill these in date order."""

    MAX_PER_BOOKING = 24

    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="instalments")
    label = models.CharField(max_length=120)
    amount = models.PositiveIntegerField(validators=RUPEES)
    due_on = models.DateField()
    position = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["due_on", "position"]

    def __str__(self) -> str:
        return self.label


class Payment(TenantModel):
    """Money the client paid the studio."""

    class Method(models.TextChoices):
        UPI = "upi", "UPI"
        CASH = "cash", "Cash"
        BANK = "bank", "Bank transfer"
        CARD = "card", "Card"
        CHEQUE = "cheque", "Cheque"

    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="payments")
    receipt_no = models.PositiveIntegerField()
    amount = models.PositiveIntegerField(validators=RUPEES)
    received_on = models.DateField()
    method = models.CharField(max_length=6, choices=Method.choices)
    note = models.CharField(max_length=200, blank=True)
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-received_on", "-receipt_no"]
        constraints = [
            models.UniqueConstraint(fields=["studio", "receipt_no"], name="payment_receipt_once")
        ]

    def __str__(self) -> str:
        return f"Receipt {self.receipt_no}"


class ReceiptCounter(TenantModel):
    """The last receipt number a studio used. Kept apart from the payments, so a number is
    never given out twice even after a client is deleted."""

    last = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["studio"], name="receipt_counter_per_studio")
        ]

    @classmethod
    def next_for(cls, studio_id) -> int:
        """Call inside a transaction: the row stays locked until it ends."""
        cls.objects.get_or_create(studio_id=studio_id)
        counter = cls.objects.select_for_update().get(studio_id=studio_id)
        counter.last += 1
        counter.save(update_fields=["last", "updated_at"])
        return counter.last


class PaymentSettings(TenantModel):
    """How clients pay this studio, and whether PickSnap may email them reminders."""

    upi_id = models.CharField(max_length=100, blank=True)
    email_clients = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["studio"], name="payment_settings_per_studio")
        ]

    @classmethod
    def for_studio(cls, studio_id) -> "PaymentSettings":
        """The studio's row, or an unsaved one with the defaults."""
        return cls.objects.filter(studio_id=studio_id).first() or cls(studio_id=studio_id)


class PaymentReminder(TenantModel):
    """A reminder sent or skipped. Kept by due date, not by instalment, because saving a
    payment plan replaces its rows. A reminder sent outside the schedule has no due date."""

    class Channel(models.TextChoices):
        EMAIL = "email", "Email"
        WHATSAPP = "whatsapp", "WhatsApp"
        SKIPPED = "skipped", "Skipped"

    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="reminders")
    channel = models.CharField(max_length=8, choices=Channel.choices)
    due_on = models.DateField(null=True, blank=True)
    step = models.SmallIntegerField(null=True, blank=True, help_text="Days after the due date.")

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["booking", "due_on", "step"], name="payment_reminder_once_per_step"
            )
        ]
