from django.db import models

from apps.core.models import TimestampedModel


class Studio(TimestampedModel):
    """One subscribing business: the tenant that owns events, photos and staff."""

    class Kind(models.TextChoices):
        STUDIO = "studio", "Studio"
        # Sells or rents products only: no events, galleries, staff or subscription.
        VENDOR = "vendor", "Vendor"

    kind = models.CharField(max_length=6, choices=Kind.choices, default=Kind.STUDIO)
    name = models.CharField(max_length=200)
    slug = models.SlugField(max_length=80, unique=True)
    is_active = models.BooleanField(default=True)
    # Branding shown to clients in galleries (plans with custom_branding only).
    logo_key = models.CharField(max_length=200, blank=True)
    accent_color = models.CharField(max_length=7, blank=True, help_text="Hex colour, e.g. #8A1C3B.")
    # "light" for a logo drawn in white or pale colours (shown on a dark backing), "dark"
    # otherwise (shown on white). Worked out from the image when it is uploaded.
    logo_tone = models.CharField(max_length=5, blank=True)
    # Studio profile: how clients reach the studio. Shown in client galleries when filled in.
    phone = models.CharField(
        max_length=16, blank=True, help_text="WhatsApp number, country code and digits only."
    )
    contact_email = models.EmailField(blank=True)
    address = models.CharField(max_length=300, blank=True)
    city = models.CharField(max_length=100, blank=True)
    pincode = models.CharField(max_length=6, blank=True)
    website = models.URLField(max_length=200, blank=True)
    instagram = models.CharField(max_length=30, blank=True, help_text="Handle without the @.")
    start_hidden = models.BooleanField(
        "Get started list hidden", default=False, help_text="The owner closed the list on Home."
    )

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name
