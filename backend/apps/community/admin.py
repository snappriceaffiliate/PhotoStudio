from django.contrib import admin
from django.db.models import Count

from .models import Comment, Member, Post, Report


class ReportInline(admin.TabularInline):
    model = Report
    extra = 0
    can_delete = False
    fields = readonly_fields = ["studio", "member", "reason", "created_at"]

    def has_add_permission(self, request, obj=None):
        return False


class ModeratedAdmin(admin.ModelAdmin):
    list_display = [
        "__str__",
        "studio",
        "member",
        "report_count",
        "hidden",
        "approved",
        "created_at",
    ]
    list_editable = ["hidden", "approved"]
    list_filter = ["hidden", "approved"]
    search_fields = ["text", "studio__name", "member__name"]
    readonly_fields = ["studio", "member", "text", "created_at"]
    inlines = [ReportInline]

    def get_queryset(self, request):
        found = super().get_queryset(request).select_related("studio", "member")
        return found.annotate(n=Count("reports")).order_by("-n", "-created_at")

    @admin.display(description="Reports", ordering="n")
    def report_count(self, obj):
        return obj.n

    def has_add_permission(self, request):
        return False


@admin.register(Post)
class PostAdmin(ModeratedAdmin):
    pass


@admin.register(Comment)
class CommentAdmin(ModeratedAdmin):
    readonly_fields = ["post", *ModeratedAdmin.readonly_fields]


@admin.register(Member)
class MemberAdmin(admin.ModelAdmin):
    list_display = ["name", "email", "blocked", "created_at"]
    list_editable = ["blocked"]
    list_filter = ["blocked"]
    search_fields = ["name", "email"]
    readonly_fields = ["google_id", "name", "email", "created_at"]

    def has_add_permission(self, request):
        return False
