from django.contrib import admin
from django.shortcuts import redirect

from .models import CostItem, TrackingSettings


class SuperuserOnly:
    """Costs and income are for the platform owner, whatever permissions other staff have."""

    def has_module_permission(self, request):
        return request.user.is_superuser

    def has_view_permission(self, request, obj=None):
        return request.user.is_superuser

    has_change_permission = has_view_permission

    def has_add_permission(self, request):
        return request.user.is_superuser

    has_delete_permission = has_view_permission


@admin.register(CostItem)
class CostItemAdmin(SuperuserOnly, admin.ModelAdmin):
    list_display = ["name", "category", "amount", "period", "renews_on", "is_active"]
    list_filter = ["category", "is_active"]


@admin.register(TrackingSettings)
class TrackingSettingsAdmin(SuperuserOnly, admin.ModelAdmin):
    """One row: the list page opens it straight away, and it cannot be added twice or deleted."""

    fieldsets = [
        (
            "Warnings",
            {"fields": ["monthly_budget", "disk_warning", "memory_warning", "backup_hours"]},
        ),
        (
            "Cloudflare R2 prices",
            {
                "description": "From developers.cloudflare.com/r2/pricing. Change them here when "
                "Cloudflare does.",
                "fields": [
                    "usd_rate",
                    "r2_storage_usd",
                    "r2_free_gb",
                    "r2_class_a_usd",
                    "r2_free_class_a",
                    "r2_class_b_usd",
                    "r2_free_class_b",
                ],
            },
        ),
        ("Payments", {"fields": ["payment_fee_percent"]}),
    ]

    def changelist_view(self, request, extra_context=None):
        if not self.has_view_permission(request):
            return super().changelist_view(request, extra_context)
        if not TrackingSettings.objects.exists():
            TrackingSettings().save()
        return redirect("admin:tracking_trackingsettings_change", 1)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
