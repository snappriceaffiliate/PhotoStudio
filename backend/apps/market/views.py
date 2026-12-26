"""Studio Products API: the public shop window, the seller's own listings, and enquiries."""

import io
import secrets
import warnings

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from PIL import Image
from rest_framework import status
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IpThrottle, IsStudioMember, require_verified_email
from apps.audit.models import record
from apps.core import storage
from apps.core.tenancy import studio_context

from . import emails
from .models import Enquiry, Listing, ListingPhoto
from .serializers import EnquirySerializer, ListingSerializer

PAGE_SIZE = 24
MAX_LISTINGS = 200
PHOTO_MAX_BYTES = 600 * 1024
PHOTO_MAX_EDGE = 2400
THUMB_EDGE = 640

# Changing what the product *is* sends a live listing back for approval; prices and city do not.
REVIEWED_FIELDS = {"title", "category", "condition", "description"}


class EnquiryIpThrottle(IpThrottle):
    scope = "enquiry_ip"


def _photo(p: ListingPhoto) -> dict:
    return {
        "id": str(p.id),
        "url": storage.signed_download_url(p.key),
        "thumb_url": storage.signed_download_url(p.thumb_key),
    }


def _summary(listing: Listing) -> dict:
    photos = list(listing.photos.all())
    return {
        "id": str(listing.id),
        "title": listing.title,
        "category": listing.category,
        "condition": listing.condition,
        "city": listing.city,
        "sale_price": listing.sale_price,
        "rent_per_day": listing.rent_per_day,
        "deposit": listing.deposit,
        "cover_url": storage.signed_download_url(photos[0].thumb_key) if photos else None,
        "seller": {"name": listing.studio.name, "kind": listing.studio.kind},
    }


def _detail(listing: Listing) -> dict:
    return {
        **_summary(listing),
        "description": listing.description,
        "photos": [_photo(p) for p in listing.photos.all()],
    }


def _mine(listing: Listing) -> dict:
    return {
        **_detail(listing),
        "status": listing.status,
        "review_note": listing.review_note,
        "enquiry_count": listing.enquiries.count(),
    }


# ---- Public ----------------------------------------------------------------------------


def _public():
    """Live listings of active accounts. Row-level security lets anyone read live rows."""
    return (
        Listing.objects.filter(status=Listing.Status.LIVE, studio__is_active=True)
        .select_related("studio")
        .prefetch_related("photos")
    )


class PublicListingsView(APIView):
    """GET ?q= &category= &type=buy|rent &city= &sort=new|low|high &page="""

    permission_classes = [AllowAny]

    def get(self, request):
        params = request.query_params
        listings = _public()
        cities = sorted(set(listings.order_by().values_list("city", flat=True)), key=str.lower)
        for word in params.get("q", "").replace("\x00", "")[:100].split():
            listings = listings.filter(
                Q(title__icontains=word) | Q(description__icontains=word) | Q(city__icontains=word)
            )
        if params.get("category") in Listing.Category.values:
            listings = listings.filter(category=params["category"])
        kind = params.get("type")
        if kind == "buy":
            listings = listings.filter(sale_price__isnull=False)
        elif kind == "rent":
            listings = listings.filter(rent_per_day__isnull=False)
        if city := params.get("city", "").replace("\x00", "").strip():
            listings = listings.filter(city__iexact=city)
        price = "rent_per_day" if kind == "rent" else "sale_price"
        if params.get("sort") in ("low", "high"):
            listings = listings.filter(**{f"{price}__isnull": False})
            order = [price if params["sort"] == "low" else f"-{price}", "id"]
        else:
            order = ["-approved_at", "id"]
        try:
            page = min(max(1, int(params.get("page", 1))), 10_000)
        except ValueError:
            page = 1
        start = (page - 1) * PAGE_SIZE
        rows = list(listings.order_by(*order)[start : start + PAGE_SIZE + 1])
        return Response(
            {
                "count": listings.count(),
                "next_page": page + 1 if len(rows) > PAGE_SIZE else None,
                "cities": cities,
                "results": [_summary(row) for row in rows[:PAGE_SIZE]],
            }
        )


class PublicListingView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, pk):
        return Response(_detail(get_object_or_404(_public(), pk=pk)))


@method_decorator(csrf_protect, name="post")
class EnquiryCreateView(APIView):
    """POST a buyer's enquiry. The answer carries the seller's WhatsApp number, which is
    never on the public page, so it cannot be collected without leaving one's own."""

    permission_classes = [AllowAny]
    throttle_classes = [EnquiryIpThrottle]

    def post(self, request, pk):
        listing = get_object_or_404(_public(), pk=pk)
        data = EnquirySerializer(data=request.data, context={"listing": listing})
        data.is_valid(raise_exception=True)
        with studio_context(listing.studio_id), transaction.atomic():
            enquiry = Enquiry.objects.create(
                studio_id=listing.studio_id, listing=listing, **data.validated_data
            )
            emails.enquiry_email(listing, enquiry)
        return Response(
            {"seller_name": listing.studio.name, "seller_phone": listing.studio.phone},
            status=status.HTTP_201_CREATED,
        )


# ---- The seller's own listings ----------------------------------------------------------


class SellerView(APIView):
    permission_classes = [IsStudioMember]

    def listings(self):
        return (
            Listing.objects.for_studio(self.request.studio_id)
            .select_related("studio")
            .prefetch_related("photos")
        )

    def listing(self, pk) -> Listing:
        return get_object_or_404(self.listings(), pk=pk)

    def answer(self, pk, code=200) -> Response:
        return Response(_mine(self.listing(pk)), status=code)


def _refuse(message: str) -> Response:
    return Response({"detail": message}, status=status.HTTP_400_BAD_REQUEST)


def _send_for_review(listing: Listing) -> None:
    listing.status = Listing.Status.PENDING
    listing.review_note = ""
    listing.save(update_fields=["status", "review_note", "updated_at"])
    emails.review_needed_email(listing)


class MyListingsView(SellerView):
    def get(self, request):
        return Response([_mine(row) for row in self.listings()])

    def post(self, request):
        """Creates a draft; photos are added next, then it is submitted for approval."""
        data = ListingSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        if self.listings().count() >= MAX_LISTINGS:
            return _refuse(f"You can have up to {MAX_LISTINGS} products. Delete an old one first.")
        listing = Listing.objects.create(studio_id=request.studio_id, **data.validated_data)
        record(request, "listing.created", detail=listing.title)
        return self.answer(listing.pk, 201)


class MyListingView(SellerView):
    def get(self, request, pk):
        return self.answer(pk)

    def patch(self, request, pk):
        listing = self.listing(pk)
        data = ListingSerializer(listing, data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        changed = {f for f, v in data.validated_data.items() if getattr(listing, f) != v}
        with transaction.atomic():
            data.save()
            if changed & REVIEWED_FIELDS:
                _review_again(listing)
        return self.answer(pk)

    def delete(self, request, pk):
        listing = self.listing(pk)
        keys = [k for p in listing.photos.all() for k in (p.key, p.thumb_key)]
        record(request, "listing.deleted", detail=listing.title)
        listing.delete()
        if keys:
            transaction.on_commit(lambda: storage.delete_keys(keys))
        return Response(status=status.HTTP_204_NO_CONTENT)


def _review_again(listing: Listing) -> None:
    """An approved product whose content changed is checked again before buyers see it."""
    if listing.status == Listing.Status.LIVE:
        _send_for_review(listing)
    elif listing.status in (Listing.Status.PAUSED, Listing.Status.SOLD):
        listing.status = Listing.Status.DRAFT
        listing.save(update_fields=["status", "updated_at"])


class ListingStatusView(SellerView):
    """POST {action}: submit (for approval), pause, sold, or resume (an approved product)."""

    def post(self, request, pk):
        listing = self.listing(pk)
        S = Listing.Status
        action = request.data.get("action")
        if action == "submit":
            if listing.status not in (S.DRAFT, S.REJECTED):
                return _refuse("This product has already been sent for approval.")
            if settings.REQUIRE_VERIFIED_EMAIL_TO_SHARE:
                require_verified_email(request.user)
            if not listing.photos.all():
                return _refuse("Add at least one photo before sending it for approval.")
            if not listing.studio.phone:
                return _refuse(
                    "Add your WhatsApp number under Settings first, so buyers can reach you."
                )
            with transaction.atomic():
                _send_for_review(listing)
        elif action in ("pause", "sold", "resume"):
            allowed, target = {
                "pause": ((S.LIVE,), S.PAUSED),
                "sold": ((S.LIVE, S.PAUSED), S.SOLD),
                "resume": ((S.PAUSED, S.SOLD), S.LIVE),
            }[action]
            if listing.status not in allowed:
                return _refuse("That is not possible for this product right now. Reload the page.")
            listing.status = target
            listing.save(update_fields=["status", "updated_at"])
        else:
            return _refuse("Unknown action.")
        record(request, f"listing.{action}", detail=listing.title)
        return self.answer(pk)


def _encode(image: Image.Image, edge: int, quality: int) -> bytes:
    copy = image.copy()
    copy.thumbnail((edge, edge))
    out = io.BytesIO()
    copy.save(out, "WEBP", quality=quality)
    return out.getvalue()


class ListingPhotosView(SellerView):
    """POST one WebP photo (multipart field "photo"), already resized by the browser."""

    parser_classes = [MultiPartParser]

    def post(self, request, pk):
        listing = self.listing(pk)
        upload = request.FILES.get("photo")
        if upload is None:
            return Response({"photo": ["Choose a photo."]}, status=400)
        if upload.size > PHOTO_MAX_BYTES:
            return Response({"photo": ["This photo is too large."]}, status=400)
        data = upload.read()
        if not storage.is_webp(data[:12]):
            return Response({"photo": ["The photo must be a WebP image."]}, status=400)
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(io.BytesIO(data)) as opened:
                    if max(opened.size) > PHOTO_MAX_EDGE:
                        return Response({"photo": ["This photo is too large."]}, status=400)
                    image = opened.convert("RGB")
        except Exception:  # noqa: BLE001 - anything Pillow cannot read is not a photo
            return Response({"photo": ["This file could not be read as a photo."]}, status=400)
        # Encoding again drops anything hidden in the file, such as where it was taken.
        full, thumb = _encode(image, PHOTO_MAX_EDGE, 84), _encode(image, THUMB_EDGE, 78)
        base = f"studios/{request.studio_id}/listings/{listing.pk}/{secrets.token_hex(8)}"
        with transaction.atomic():
            # The row lock keeps two uploads at once from passing the limit together.
            Listing.objects.select_for_update(of=("self",)).get(pk=listing.pk)
            photos = ListingPhoto.objects.for_studio(request.studio_id).filter(listing=listing)
            if photos.count() >= ListingPhoto.MAX_PER_LISTING:
                return Response(
                    {"photo": [f"Add up to {ListingPhoto.MAX_PER_LISTING} photos."]}, status=400
                )
            last = photos.order_by("-position").first()
            storage.put_object(f"{base}.webp", full, "image/webp")
            storage.put_object(f"{base}-thumb.webp", thumb, "image/webp")
            ListingPhoto.objects.create(
                studio_id=request.studio_id,
                listing=listing,
                position=last.position + 1 if last else 0,
                key=f"{base}.webp",
                thumb_key=f"{base}-thumb.webp",
            )
            _review_again(listing)
        return self.answer(pk, 201)


class ListingPhotoView(SellerView):
    def delete(self, request, pk, photo_pk):
        listing = self.listing(pk)
        photo = get_object_or_404(listing.photos.all(), pk=photo_pk)
        if listing.photos.count() == 1 and listing.status in (
            Listing.Status.LIVE,
            Listing.Status.PENDING,
        ):
            return _refuse(
                "A product needs at least one photo. Add another before removing this one."
            )
        keys = [photo.key, photo.thumb_key]
        photo.delete()
        storage.delete_keys(keys)
        return self.answer(pk)


class MyEnquiriesView(SellerView):
    """GET the newest 200 enquiries about this seller's products."""

    def get(self, request):
        rows = Enquiry.objects.for_studio(request.studio_id).select_related("listing")[:200]
        return Response(
            [
                {
                    "id": str(e.id),
                    "listing_id": str(e.listing_id),
                    "listing_title": e.listing.title,
                    "kind": e.kind,
                    "name": e.name,
                    "phone": e.phone,
                    "message": e.message,
                    "from_date": e.from_date,
                    "to_date": e.to_date,
                    "created_at": e.created_at,
                }
                for e in rows
            ]
        )
