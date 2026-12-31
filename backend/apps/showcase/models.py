"""A studio's public page at /s/<slug>: photos, what they do, and an enquiry form.

The name, phone, city, website and Instagram come from the studio's profile, so they are
kept in one place. Nothing is public until the owner publishes the page.
"""

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from apps.core.models import TenantModel

SERVICES = [
    "Wedding photography",
    "Candid photography",
    "Wedding films",
    "Traditional video",
    "Pre-wedding shoots",
    "Engagement",
    "Drone",
    "Albums",
    "Maternity",
    "Baby and kids",
    "Birthdays",
    "Other events",
]


class StudioPage(TenantModel):
    published = models.BooleanField(default=False)
    about = models.TextField(max_length=1000, blank=True)
    services = models.JSONField(default=list, blank=True)
    areas = models.CharField(max_length=200, blank=True, help_text="Cities the studio works in.")
    starting_price = models.PositiveIntegerField(
        null=True, blank=True, validators=[MinValueValidator(1), MaxValueValidator(100_000_000)]
    )

    featured = models.BooleanField(
        default=False, help_text="Shown first in Top studios. Only PickSnap sets this."
    )

    class Meta:
        constraints = [models.UniqueConstraint(fields=["studio"], name="page_per_studio")]

    @classmethod
    def for_studio(cls, studio_id) -> "StudioPage":
        """The studio's page, or an unsaved draft."""
        return cls.objects.filter(studio_id=studio_id).first() or cls(studio_id=studio_id)


class PagePhoto(TenantModel):
    """A photo on the page. The first one is the cover. `key` is the WebP the page shows;
    a JPEG beside it is what WhatsApp shows when the link is shared."""

    MAX_PER_STUDIO = 20

    key = models.CharField(max_length=200)
    width = models.PositiveIntegerField()
    height = models.PositiveIntegerField()
    position = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["position", "created_at"]
        indexes = [models.Index(fields=["studio", "position"], name="page_photo_order")]

    @property
    def preview_key(self) -> str:
        return self.key.removesuffix(".webp") + ".jpg"
