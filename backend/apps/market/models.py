"""Studio Products: equipment and supplies that studios and vendors sell or rent.

A listing belongs to the account that posted it (a studio or a vendor, both `Studio` rows).
Anyone can read a live listing; everything else about it stays inside the seller's account.
PickSnap takes no payment: buyers send an enquiry and the two sides arrange the rest.
"""

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from apps.core.models import TenantModel

MAX_RUPEES = 10_000_000
RUPEES = [MinValueValidator(1), MaxValueValidator(MAX_RUPEES)]


class Listing(TenantModel):
    class Category(models.TextChoices):
        CAMERAS = "cameras", "Cameras"
        LENSES = "lenses", "Lenses"
        LIGHTING = "lighting", "Lighting"
        SUPPORT = "support", "Tripods and gimbals"
        DRONES = "drones", "Drones"
        AUDIO = "audio", "Audio"
        BACKDROPS = "backdrops", "Backdrops and props"
        ALBUMS = "albums", "Albums and frames"
        PRINTING = "printing", "Printers and paper"
        COMPUTERS = "computers", "Computers and storage"
        OTHER = "other", "Other"

    class Condition(models.TextChoices):
        NEW = "new", "New"
        LIKE_NEW = "like_new", "Like new"
        GOOD = "good", "Good"
        FAIR = "fair", "Fair"

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PENDING = "pending", "Waiting for approval"
        LIVE = "live", "Live"
        REJECTED = "rejected", "Changes needed"
        PAUSED = "paused", "Paused"
        SOLD = "sold", "Sold"

    title = models.CharField(max_length=120)
    category = models.CharField(max_length=12, choices=Category.choices)
    condition = models.CharField(max_length=10, choices=Condition.choices)
    description = models.TextField(max_length=3000, blank=True)
    city = models.CharField(max_length=100)
    # Whole rupees. A set price is what makes it "for sale", a set day rate "for rent".
    sale_price = models.PositiveIntegerField(null=True, blank=True, validators=RUPEES)
    rent_per_day = models.PositiveIntegerField(null=True, blank=True, validators=RUPEES)
    deposit = models.PositiveIntegerField(null=True, blank=True, validators=RUPEES)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DRAFT)
    review_note = models.CharField(
        max_length=500, blank=True, help_text="Shown to the seller when changes are needed."
    )
    approved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["status", "-approved_at"], name="listing_live_recent"),
            models.Index(fields=["studio", "-created_at"], name="listing_studio_recent"),
        ]
        constraints = [
            models.CheckConstraint(
                name="listing_for_sale_or_rent",
                condition=models.Q(sale_price__isnull=False) | models.Q(rent_per_day__isnull=False),
            )
        ]

    def __str__(self) -> str:
        return self.title


class ListingPhoto(TenantModel):
    MAX_PER_LISTING = 6

    listing = models.ForeignKey(Listing, on_delete=models.CASCADE, related_name="photos")
    position = models.PositiveSmallIntegerField(default=0)
    key = models.CharField(max_length=200)
    thumb_key = models.CharField(max_length=200)

    class Meta:
        ordering = ["position", "created_at"]


class Enquiry(TenantModel):
    """A buyer's message about a listing. `studio` is the seller, who alone can read it."""

    class Kind(models.TextChoices):
        BUY = "buy", "Buy"
        RENT = "rent", "Rent"

    listing = models.ForeignKey(Listing, on_delete=models.CASCADE, related_name="enquiries")
    kind = models.CharField(max_length=4, choices=Kind.choices)
    name = models.CharField(max_length=150)
    phone = models.CharField(max_length=16)
    message = models.CharField(max_length=1000, blank=True)
    from_date = models.DateField(null=True, blank=True)
    to_date = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        verbose_name_plural = "enquiries"
        indexes = [models.Index(fields=["studio", "-created_at"], name="enquiry_studio_recent")]

    def __str__(self) -> str:
        return f"{self.name}: {self.listing_id}"
