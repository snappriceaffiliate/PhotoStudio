"""Album Design: wedding albums laid out from the photos a client selected.

The browser does the drawing. The server keeps the layout (which photo sits where, and with
which light settings), the studio's saved templates and looks, and the page pictures the
client is shown. Originals are never uploaded: print pages are made on the studio's computer.
"""

import secrets

from django.db import models

from apps.core.models import TenantModel


class AlbumDesign(TenantModel):
    class Status(models.TextChoices):
        DRAFT = "draft", "Designing"
        SHARED = "shared", "With the client"
        CHANGES = "changes", "Changes asked"
        APPROVED = "approved", "Approved"

    event = models.ForeignKey("events.Event", on_delete=models.CASCADE, related_name="designs")
    title = models.CharField(max_length=120)
    pages = models.JSONField(default=list, help_text="Checked by serializers.DesignSerializer.")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DRAFT)
    # The client's page is reached by this secret link, without a login.
    share_token = models.CharField(max_length=64, null=True, blank=True, unique=True)
    shared_pages = models.JSONField(default=list, help_text="Storage keys of the client's pages.")
    shared_at = models.DateTimeField(null=True, blank=True)
    client_comment = models.TextField(max_length=2000, blank=True)
    answered_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self) -> str:
        return self.title

    def prefix(self) -> str:
        """Inside the event's folder, so deleting the event also removes these files."""
        return f"studios/{self.studio_id}/events/{self.event_id}/designs/{self.pk}"

    def edited_key(self, name: str) -> str:
        """The finished picture of a page edited in the photo editor."""
        return f"{self.prefix()}/edited/{name}.jpg"

    def new_token(self) -> str:
        return secrets.token_urlsafe(24)


class AlbumTemplate(TenantModel):
    """A studio's own template: page layouts plus background, spacing and corners."""

    name = models.CharField(max_length=60)
    data = models.JSONField()

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class LookPreset(TenantModel):
    """A studio's saved light and retouching settings."""

    name = models.CharField(max_length=60)
    data = models.JSONField()

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name
