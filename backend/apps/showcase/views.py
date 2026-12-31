"""The studio's public page: the owner's editor, and what visitors see and send."""

import io
import secrets
from datetime import timedelta
from html import escape

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Max
from django.http import HttpResponse
from django.utils import timezone
from PIL import Image, ImageOps
from rest_framework.exceptions import NotFound, Throttled, ValidationError
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.accounts.permissions import IpThrottle, IsStudioOwner, require_verified_email
from apps.audit.models import record
from apps.billing import entitlements
from apps.bookings.models import Booking, Function
from apps.core import storage
from apps.core.tenancy import studio_context
from apps.notifications.emails import enquiry_email
from apps.studios.models import Studio
from apps.studios.views import client_branding

from .models import SERVICES, PagePhoto, StudioPage
from .serializers import EnquirySerializer, PageSerializer

PHOTO_MAX_BYTES = 450 * 1024
PHOTO_MAX_EDGE = 2400
PREVIEW_SIZE = (1200, 630)
MAX_ENQUIRIES_A_DAY = 40  # per studio, so nobody can flood a studio's client list


def page_url(studio: Studio) -> str:
    return f"{settings.APP_URL}/s/{studio.slug}"


def photos_data(studio_id) -> list[dict]:
    return [
        {
            "id": p.pk,
            "url": storage.signed_download_url(p.key),
            "width": p.width,
            "height": p.height,
        }
        for p in PagePhoto.objects.for_studio(studio_id)
    ]


# ---- The owner's editor ------------------------------------------------------------------


def editor_data(studio_id) -> dict:
    studio = Studio.objects.get(pk=studio_id)
    page = StudioPage.for_studio(studio_id)
    return {
        "published": page.published,
        "slug": studio.slug,
        "url": page_url(studio),
        "about": page.about,
        "services": page.services,
        "service_options": SERVICES,
        "areas": page.areas,
        "starting_price": page.starting_price,
        "photos": photos_data(studio_id),
        "max_photos": PagePhoto.MAX_PER_STUDIO,
        "has_phone": bool(studio.phone),
    }


class PageView(APIView):
    """GET the page. PATCH its words and address."""

    permission_classes = [IsStudioOwner]

    def get(self, request):
        return Response(editor_data(request.studio_id))

    def patch(self, request):
        page = StudioPage.for_studio(request.studio_id)
        form = PageSerializer(
            page, data=request.data, partial=True, context={"studio_id": request.studio_id}
        )
        form.is_valid(raise_exception=True)
        fields = form.validated_data
        slug = fields.pop("slug", None)
        try:
            with transaction.atomic():
                if slug:
                    Studio.objects.filter(pk=request.studio_id).update(slug=slug)
                for name, value in fields.items():
                    setattr(page, name, value)
                page.save()
        except IntegrityError:  # someone took the address a moment ago
            raise ValidationError(
                {"slug": ["Another studio uses this address. Try another."]}
            ) from None
        record(request, "studio.page", detail="changed")
        return Response(editor_data(request.studio_id))


class PublishView(APIView):
    """PUT {published: true|false}."""

    permission_classes = [IsStudioOwner]

    def put(self, request):
        published = request.data.get("published")
        if not isinstance(published, bool):
            raise ValidationError({"published": ["Choose published or not."]})
        page = StudioPage.for_studio(request.studio_id)
        if published:
            entitlements.require_can_work(request.studio_id)
            require_verified_email(request.user)
            if not PagePhoto.objects.for_studio(request.studio_id).exists():
                raise ValidationError({"detail": "Add at least one photo before you publish."})
        page.published = published
        page.save()
        record(request, "studio.page", detail="published" if published else "unpublished")
        return Response(editor_data(request.studio_id))


def _open_webp(data: bytes) -> Image.Image:
    """Decode the upload, refusing anything that is not a WebP of a sensible size. The size
    is read from the header first, so a tiny file cannot unpack into a huge image."""
    if not storage.is_webp(data[:12]):
        raise ValidationError({"photo": ["The photo must be a WebP image."]})
    try:
        image = Image.open(io.BytesIO(data), formats=["WEBP"])
        if max(image.size) > PHOTO_MAX_EDGE:
            raise ValidationError({"photo": ["This photo is too large."]})
        return image.convert("RGB")
    except (OSError, ValueError, Image.DecompressionBombError):
        raise ValidationError({"photo": ["This photo could not be read."]}) from None


def _preview(image: Image.Image) -> bytes:
    out = io.BytesIO()
    # Wedding portraits keep faces in the upper part, so crop a little above the middle.
    ImageOps.fit(image, PREVIEW_SIZE, centering=(0.5, 0.35)).save(out, "JPEG", quality=80)
    return out.getvalue()


class PagePhotosView(APIView):
    """POST a WebP photo (multipart "photo"). PUT {ids: [...]} sets the order."""

    permission_classes = [IsStudioOwner]
    parser_classes = [MultiPartParser, JSONParser]

    def post(self, request):
        entitlements.require_can_work(request.studio_id)
        upload = request.FILES.get("photo")
        if upload is None:
            raise ValidationError({"photo": ["Choose a photo."]})
        if upload.size > PHOTO_MAX_BYTES:
            raise ValidationError({"photo": ["The photo must be under 450 KB after resizing."]})
        data = upload.read()
        image = _open_webp(data)
        photos = PagePhoto.objects.for_studio(request.studio_id)
        with transaction.atomic():
            Studio.objects.select_for_update().get(pk=request.studio_id)  # one upload at a time
            if photos.count() >= PagePhoto.MAX_PER_STUDIO:
                raise ValidationError(
                    {"photo": [f"Your page can show {PagePhoto.MAX_PER_STUDIO} photos."]}
                )
            last = photos.aggregate(last=Max("position"))["last"]
            photo = PagePhoto(
                studio_id=request.studio_id,
                key=f"studios/{request.studio_id}/page/{secrets.token_hex(8)}.webp",
                width=image.width,
                height=image.height,
                position=0 if last is None else last + 1,
            )
            storage.put_object(photo.key, data, "image/webp")
            storage.put_object(photo.preview_key, _preview(image), "image/jpeg")
            photo.save()
        return Response(editor_data(request.studio_id), status=201)

    def put(self, request):
        ids = request.data.get("ids")
        photos = {str(p.pk): p for p in PagePhoto.objects.for_studio(request.studio_id)}
        if not isinstance(ids, list) or sorted(map(str, ids)) != sorted(photos):
            raise ValidationError({"detail": "The photos changed. Reload the page and try again."})
        for position, pk in enumerate(ids):
            photos[str(pk)].position = position
        PagePhoto.objects.bulk_update(photos.values(), ["position"])
        return Response(editor_data(request.studio_id))


class PagePhotoView(APIView):
    permission_classes = [IsStudioOwner]

    def delete(self, request, pk):
        photos = PagePhoto.objects.for_studio(request.studio_id)
        photo = photos.filter(pk=pk).first()
        if photo is None:
            raise NotFound()
        if photos.count() == 1 and StudioPage.for_studio(request.studio_id).published:
            raise ValidationError(
                {"detail": "Your page needs one photo. Add another first, or take the page down."}
            )
        photo.delete()
        storage.delete_object(photo.key)
        storage.delete_object(photo.preview_key)
        return Response(editor_data(request.studio_id))


# ---- What visitors see -------------------------------------------------------------------


def find_studio(slug: str) -> Studio | None:
    return Studio.objects.filter(slug=slug, is_active=True).first()


def is_live(studio: Studio) -> bool:
    """Published, and the studio's plan is running. Call inside the studio's context."""
    return (
        StudioPage.for_studio(studio.pk).published and entitlements.access_for(studio.pk).can_work
    )


class PublicPageView(APIView):
    """What a visitor sees. The studio's own people can also see the page before it is live."""

    permission_classes = [AllowAny]

    def get(self, request, slug):
        studio = find_studio(slug)
        if studio is None:
            raise NotFound()
        with studio_context(studio.pk):
            live = is_live(studio)
            if not live and request.studio_id != studio.pk:
                raise NotFound()
            page = StudioPage.for_studio(studio.pk)
            return Response(
                {
                    "live": live,
                    "name": studio.name,
                    "about": page.about,
                    "services": page.services,
                    "areas": page.areas or studio.city,
                    "starting_price": page.starting_price,
                    "photos": photos_data(studio.pk),
                    "phone": studio.phone,
                    "website": studio.website,
                    "instagram": studio.instagram,
                    "branding": client_branding(studio),
                }
            )


class PreviewImageView(APIView):
    """The picture WhatsApp and other apps show for the link: a lasting address, unlike the
    signed photo links, which stop working after some minutes."""

    permission_classes = [AllowAny]

    def get(self, request, slug):
        studio = find_studio(slug)
        if studio is None:
            raise NotFound()
        with studio_context(studio.pk):
            cover = PagePhoto.objects.for_studio(studio.pk).first() if is_live(studio) else None
        if cover is None:
            raise NotFound()
        response = HttpResponse(storage.read_object(cover.preview_key), content_type="image/jpeg")
        response["Cache-Control"] = "public, max-age=3600"
        return response


class EnquiryIpThrottle(IpThrottle):
    scope = "enquiry_ip"


class EnquiryView(APIView):
    """A visitor's enquiry becomes a client at the Enquiry stage, and the owner gets an email."""

    permission_classes = [AllowAny]
    throttle_classes = [EnquiryIpThrottle]

    def post(self, request, slug):
        studio = find_studio(slug)
        if studio is None:
            raise NotFound()
        with studio_context(studio.pk):
            if not is_live(studio):
                raise NotFound()
            form = EnquirySerializer(data=request.data)
            form.is_valid(raise_exception=True)
            # "company" is hidden from people; only programs that fill every box use it.
            if not request.data.get("company"):
                self._save(studio, form.validated_data)
        return Response({"sent": True}, status=201)

    @staticmethod
    def _save(studio, v) -> None:
        since = timezone.now() - timedelta(days=1)
        today = Booking.objects.for_studio(studio.pk).filter(
            source=Booking.Source.PAGE, created_at__gte=since
        )
        if today.count() >= MAX_ENQUIRIES_A_DAY:
            raise Throttled(detail="This form is busy today. Please contact the studio directly.")
        occasion, venue, date = v.get("occasion", ""), v.get("venue", ""), v.get("date")
        with transaction.atomic():
            booking = Booking.objects.create(
                studio_id=studio.pk,
                client_name=v["name"],
                phone=v["phone"],
                email=v.get("email", ""),
                notes=v.get("message", ""),
                source=Booking.Source.PAGE,
            )
            if occasion or venue or date:
                Function.objects.create(
                    studio_id=studio.pk,
                    booking=booking,
                    name=occasion or "Event",
                    date=date,
                    venue=venue,
                )
            for owner in User.objects.filter(
                studio_id=studio.pk, role=User.Role.OWNER, is_active=True
            ):
                enquiry_email(owner, booking, occasion, date, venue)


# ---- The link preview --------------------------------------------------------------------


def link_preview(html: str, path: str) -> tuple[str, bool]:
    """The app's HTML with the studio's name, words and cover photo in its preview tags, and
    whether the page is live. Called for /s/<slug> addresses (see apps/core/views.py)."""
    slug = path.removeprefix("/s/").strip("/")
    studio = find_studio(slug)
    if studio is None:
        return html, False
    with studio_context(studio.pk):
        if not is_live(studio):
            return html, False
        page = StudioPage.for_studio(studio.pk)
        cover = PagePhoto.objects.for_studio(studio.pk).first()
    place = page.areas or studio.city
    title = f"{studio.name}: wedding photography{f' in {place}' if place else ''}"
    words = " ".join(page.about.split())
    if len(words) > 160:
        words = words[:157].rsplit(" ", 1)[0] + "…"
    words = words or f"See photos by {studio.name} and check if your date is free."
    swaps = {
        "PickSnap: client photo selection for wedding studios": title,
        (
            "Share every wedding as a private gallery your couple opens on WhatsApp. They and "
            "their family pick their favourite photos; you get the final list, ready to edit."
        ): words,
        (
            "Share every wedding as a private gallery your couple opens on WhatsApp. "
            "They pick their favourites; you get the final list."
        ): words,
        "PickSnap: Every wedding, shared. Every favourite, picked.": f"Photo by {studio.name}",
    }
    if cover:
        # The photo's id makes a new address when the cover changes, so apps fetch it again.
        image = (
            f"{settings.APP_URL}/api/v1/public/studios/{studio.slug}/preview.jpg?v={cover.pk.hex}"
        )
        swaps["https://picksnap.in/static/og-image.png"] = image
        swaps['content="image/png"'] = 'content="image/jpeg"'
    for old, new in swaps.items():
        html = html.replace(old, new if old.startswith("content=") else escape(new))
    return html, True
