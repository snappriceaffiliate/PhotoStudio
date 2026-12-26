from django.contrib import admin, messages
from django.db import transaction
from django.utils import timezone
from django.utils.html import format_html, format_html_join

from apps.core import storage

from . import emails
from .models import Enquiry, Listing


def review(listing: Listing, status: str, note: str = "") -> None:
    """Record the decision and tell the seller."""
    listing.status = status
    listing.review_note = "" if status == Listing.Status.LIVE else note
    if status == Listing.Status.LIVE:
        listing.approved_at = timezone.now()
    with transaction.atomic():
        listing.save(update_fields=["status", "review_note", "approved_at", "updated_at"])
        emails.reviewed_email(listing)


@admin.register(Listing)
class ListingAdmin(admin.ModelAdmin):
    """Approve or send back products. Sellers edit their own; here only the decision changes."""

    list_display = [
        "title",
        "studio",
        "category",
        "sale_price",
        "rent_per_day",
        "city",
        "status",
        "created_at",
    ]
    list_filter = ["status", "category", "studio__kind"]
    search_fields = ["title", "studio__name", "city"]
    list_select_related = ["studio"]
    actions = ["approve"]
    fields = [
        "title", "studio", "photo_preview", "description", "category", "condition", "city",
        "sale_price", "rent_per_day", "deposit", "approved_at", "status", "review_note",
    ]  # fmt: skip
    readonly_fields = [f for f in fields if f not in ("status", "review_note")]

    def has_add_permission(self, request):
        return False

    @admin.display(description="Photos")
    def photo_preview(self, listing):
        return format_html_join(
            "",
            '<a href="{}" target="_blank" rel="noopener"><img src="{}" alt="" style="height:170px;border-radius:10px;margin:0 8px 8px 0"></a>',
            (
                (storage.signed_download_url(p.key), storage.signed_download_url(p.thumb_key))
                for p in listing.photos.all()
            ),
        ) or format_html("<span>No photos</span>")

    def save_model(self, request, obj, form, change):
        decided = (Listing.Status.LIVE, Listing.Status.REJECTED)
        if "status" in form.changed_data and obj.status in decided:
            review(obj, obj.status, obj.review_note)
        else:
            super().save_model(request, obj, form, change)

    @admin.action(description="Approve: make live")
    def approve(self, request, queryset):
        waiting = list(queryset.filter(status=Listing.Status.PENDING).select_related("studio"))
        for listing in waiting:
            review(listing, Listing.Status.LIVE)
        self.message_user(request, f"{len(waiting)} approved.", messages.SUCCESS)

    def delete_model(self, request, obj):
        keys = [k for p in obj.photos.all() for k in (p.key, p.thumb_key)]
        super().delete_model(request, obj)
        if keys:
            transaction.on_commit(lambda: storage.delete_keys(keys))

    def delete_queryset(self, request, queryset):
        for listing in queryset:
            self.delete_model(request, listing)


@admin.register(Enquiry)
class EnquiryAdmin(admin.ModelAdmin):
    list_display = ["created_at", "listing", "kind", "name", "studio"]
    list_filter = ["kind"]
    list_select_related = ["listing", "studio"]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False
