from django.contrib import admin

from .models import StudioPage


@admin.register(StudioPage)
class StudioPageAdmin(admin.ModelAdmin):
    """Untick "published" to take a page down. To keep it down, make the studio inactive."""

    list_display = ["studio", "published", "featured", "areas", "updated_at"]
    list_editable = ["featured"]
    list_filter = ["published", "featured"]
    search_fields = ["studio__name", "studio__slug"]
    readonly_fields = ["studio"]
