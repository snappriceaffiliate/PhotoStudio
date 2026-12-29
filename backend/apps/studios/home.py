"""The studio's Home screen: a few numbers for each service, and the first steps of a new one."""

from datetime import timedelta

from django.db.models import Count
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsStudioMember
from apps.clients.models import Selection
from apps.design.models import AlbumDesign
from apps.events.models import Event
from apps.market.models import Enquiry, Listing
from apps.photos.models import Photo

from .models import Studio


def _by_status(rows) -> dict[str, int]:
    return dict(rows.order_by().values_list("status").annotate(n=Count("pk")))


def _studio_steps(studio: Studio) -> dict:
    events = Event.objects.for_studio(studio.pk).filter(album_only=False)
    photos = Photo.objects.for_studio(studio.pk).filter(event__album_only=False, status="ready")
    shared = events.filter(status__in=[Event.Status.SHARED, Event.Status.SUBMITTED])
    # A later step also ticks the earlier ones: its event may have been archived or deleted since.
    is_chosen = (
        shared.filter(status=Event.Status.SUBMITTED).exists()
        or Selection.objects.for_studio(studio.pk).exists()
    )
    is_shared = is_chosen or shared.exists()
    has_photos = is_shared or photos.exists()
    # The event the next step is about.
    if is_shared:
        target = shared
    elif has_photos:
        target = events.filter(pk__in=photos.values("event_id"))
    else:
        target = events.exclude(status=Event.Status.ARCHIVED)
    return {
        "done": {
            "event": has_photos or events.exists(),
            "photos": has_photos,
            "shared": is_shared,
            "chosen": is_chosen,
        },
        "next_id": target.values_list("pk", flat=True).first(),
        "logo": bool(studio.logo_key),
    }


def _vendor_steps(studio: Studio) -> dict:
    listings = Listing.objects.for_studio(studio.pk)
    drafts = listings.filter(status=Listing.Status.DRAFT)
    is_live = listings.filter(approved_at__isnull=False).exists()
    return {
        "done": {
            "profile": bool(studio.city),
            "product": listings.exists(),
            "sent": is_live or listings.exclude(status=Listing.Status.DRAFT).exists(),
            "live": is_live,
        },
        "next_id": drafts.values_list("pk", flat=True).first(),
    }


def _start(user) -> dict | None:
    """The first steps, for the owner, until they are all done or the owner hides them."""
    studio = Studio.objects.get(pk=user.studio_id)
    if studio.start_hidden or not user.is_owner:
        return None
    steps = _vendor_steps(studio) if studio.kind == Studio.Kind.VENDOR else _studio_steps(studio)
    return None if all(steps["done"].values()) else steps


class HomeView(APIView):
    """GET what Home shows. POST {} hides the Get started list for good (owner only)."""

    permission_classes = [IsStudioMember]

    def post(self, request):
        if not request.user.is_owner:
            return Response({"detail": "Only the studio owner can hide this."}, status=403)
        Studio.objects.filter(pk=request.studio_id).update(start_hidden=True)
        return Response(status=204)

    def get(self, request):
        studio = request.studio_id
        week_ago = timezone.now() - timedelta(days=7)
        return Response(
            {
                "events": _by_status(Event.objects.for_studio(studio).filter(album_only=False)),
                "albums": _by_status(AlbumDesign.objects.for_studio(studio)),
                "products": _by_status(Listing.objects.for_studio(studio)),
                "enquiries_this_week": Enquiry.objects.for_studio(studio)
                .filter(created_at__gte=week_ago)
                .count(),
                "start": _start(request.user),
            }
        )
