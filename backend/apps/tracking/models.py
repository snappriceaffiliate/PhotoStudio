"""What the tracking dashboard remembers and what the platform owner fills in.

These tables are about the platform, not about one studio, so they have no row-level security.
Only the Django admin (superusers, after the second login step) and background jobs use them.
"""

from decimal import Decimal

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone

from apps.core.models import TimestampedModel


class Snapshot(models.Model):
    """One measurement. Hourly ones are small and kept 30 days; full ones are kept for good."""

    class Kind(models.TextChoices):
        HOUR = "hour", "Server and database, every hour"
        FULL = "full", "Everything, four times a day"
        BACKUP = "backup", "A database backup finished"

    kind = models.CharField(max_length=6, choices=Kind.choices)
    at = models.DateTimeField(default=timezone.now)
    data = models.JSONField(default=dict)

    class Meta:
        ordering = ["-at"]
        indexes = [models.Index(fields=["kind", "-at"], name="snapshot_kind_recent")]

    def __str__(self) -> str:
        return f"{self.kind} {self.at:%Y-%m-%d %H:%M}"


class CostItem(TimestampedModel):
    """A bill that no system reports by itself: the server, the domain, email and so on."""

    class Category(models.TextChoices):
        SERVER = "server", "Server"
        DOMAIN = "domain", "Domain"
        EMAIL = "email", "Email"
        SOFTWARE = "software", "Software and services"
        OTHER = "other", "Other"

    class Period(models.TextChoices):
        MONTH = "month", "Every month"
        YEAR = "year", "Every year"

    name = models.CharField(max_length=80)
    category = models.CharField(max_length=10, choices=Category.choices, default=Category.SERVER)
    amount = models.DecimalField(
        "amount (₹)", max_digits=10, decimal_places=2, validators=[MinValueValidator(0)]
    )
    period = models.CharField(max_length=5, choices=Period.choices, default=Period.MONTH)
    renews_on = models.DateField(
        null=True, blank=True, help_text="The dashboard reminds you 14 days before."
    )
    is_active = models.BooleanField(default=True, help_text="Untick when you stop paying for it.")
    note = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ["category", "name"]
        verbose_name = "cost"

    def __str__(self) -> str:
        return self.name

    @property
    def monthly(self) -> Decimal:
        return self.amount / 12 if self.period == self.Period.YEAR else self.amount


def _price(label: str, default: str, help_text: str = "") -> models.DecimalField:
    return models.DecimalField(
        label,
        max_digits=9,
        decimal_places=4,
        default=Decimal(default),
        validators=[MinValueValidator(0)],
        help_text=help_text,
    )


def _percent(label: str, default: int, help_text: str = "") -> models.PositiveSmallIntegerField:
    return models.PositiveSmallIntegerField(
        label,
        default=default,
        validators=[MinValueValidator(1), MaxValueValidator(100)],
        help_text=help_text,
    )


class TrackingSettings(models.Model):
    """Prices and warning levels, edited in the Django admin. There is only one row."""

    id = models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False)
    monthly_budget = models.PositiveIntegerField(
        "monthly budget (₹)", null=True, blank=True, help_text="Empty: no budget warning."
    )
    disk_warning = _percent("disk warning (%)", 80)
    memory_warning = _percent("memory warning (%)", 90)
    backup_hours = models.PositiveSmallIntegerField(
        "backup warning (hours)",
        default=30,
        validators=[MinValueValidator(1)],
        help_text="Warn when the last database backup is older than this.",
    )
    usd_rate = _price("rupees for one US dollar", "90", "Cloudflare bills in dollars.")
    # https://developers.cloudflare.com/r2/pricing/ read on 30 December 2026.
    r2_storage_usd = _price(
        "R2 storage ($ per GB each month)",
        "0.015",
        "Cloudflare raises this to 0.0185 on 15 March 2027 for accounts opened before 2027.",
    )
    r2_free_gb = models.PositiveIntegerField("R2 free storage (GB)", default=10)
    r2_class_a_usd = _price("R2 writes and lists ($ per million, Class A)", "4.5")
    r2_free_class_a = models.PositiveIntegerField("R2 free Class A requests", default=1_000_000)
    r2_class_b_usd = _price("R2 reads ($ per million, Class B)", "0.36")
    r2_free_class_b = models.PositiveIntegerField("R2 free Class B requests", default=10_000_000)
    payment_fee_percent = _price(
        "payment fee (% of income)",
        "2.36",
        "Razorpay's fee with GST: 2% plus 18% is 2.36%. Check it against your own agreement.",
    )

    class Meta:
        verbose_name = verbose_name_plural = "prices and warnings"

    def __str__(self) -> str:
        return "Prices and warnings"

    def save(self, *args, **kwargs):
        self.pk = 1  # a single row
        super().save(*args, **kwargs)

    @classmethod
    def current(cls) -> "TrackingSettings":
        return cls.objects.filter(pk=1).first() or cls(pk=1)
