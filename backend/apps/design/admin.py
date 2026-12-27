from django.contrib import admin

from .models import AlbumDesign


@admin.register(AlbumDesign)
class AlbumDesignAdmin(admin.ModelAdmin):
    """Read-only: albums are made and changed in the studio's own screens."""

    list_display = ["title", "studio", "status", "updated_at"]
    list_filter = ["status"]
    search_fields = ["title", "studio__name"]
    fields = ["title", "studio", "event", "status", "client_comment", "shared_at", "answered_at"]
    readonly_fields = fields

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
