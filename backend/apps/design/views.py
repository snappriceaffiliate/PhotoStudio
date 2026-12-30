"""Album Design API: the studio's albums, templates and looks, and the client's preview."""

import io
import uuid
import warnings

from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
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
from apps.billing import entitlements
from apps.clients.models import Selection
from apps.core import storage
from apps.core.tenancy import bypass_rls
from apps.events.models import Event
from apps.photos import tasks
from apps.photos.models import Photo

from .models import AlbumDesign, AlbumTemplate, LookPreset
from .serializers import (
    MAX_PAGES,
    ClientAnswerSerializer,
    DesignSerializer,
    PresetSerializer,
    TemplateSerializer,
    art_files,
)

PREVIEW_MAX_BYTES = 1024 * 1024
PREVIEW_MAX_EDGE = 2600
EDITED_MAX_BYTES = 60 * 1024 * 1024
ART_MAX_BYTES = 40 * 1024 * 1024
LAYERS_MAX_BYTES = 150 * 1024 * 1024
ART_PER_REQUEST = 100
MAX_SAVED = 100


class AlbumPreviewThrottle(IpThrottle):
    scope = "album_preview_ip"


def _refuse(message: str) -> Response:
    return Response({"detail": message}, status=status.HTTP_400_BAD_REQUEST)


def _art_prefix(studio_id) -> str:
    return f"studios/{studio_id}/album-art/"


def _art_urls(studio_id, files) -> dict:
    """Links to PSD template files by name: `full` for print, `screen`, and `layers`."""
    prefix = _art_prefix(studio_id)
    urls = {}
    for file in sorted(files):
        name, kind = file.rsplit(".", 1)[0].split("-")
        urls.setdefault(name, {})[kind] = storage.signed_download_url(prefix + file)
    return urls


def _missing_art(studio_id, files) -> bool:
    if not files:
        return False
    prefix = _art_prefix(studio_id)
    sizes = storage.list_sizes(prefix)
    return not all(
        0 < sizes.get(prefix + f, 0) <= (ART_MAX_BYTES if f.endswith(".webp") else LAYERS_MAX_BYTES)
        for f in files
    )


def _drop_unused_art(studio_id, files) -> None:
    """Deletes template files once no template and no album uses them."""
    if not files:
        return
    templates = AlbumTemplate.objects.for_studio(studio_id).values_list("data", flat=True)
    designs = AlbumDesign.objects.for_studio(studio_id).values_list("pages", flat=True)
    unused = set(files)
    for data in templates.iterator():
        unused -= art_files(data["layouts"])
    for pages in designs.iterator():
        unused -= art_files(pages)
    prefix = _art_prefix(studio_id)
    keys = [prefix + f for f in sorted(unused)]
    if keys:
        transaction.on_commit(lambda: storage.delete_keys(keys))


def _photo(p: Photo) -> dict:
    return {
        "id": str(p.id),
        "filename": p.original_filename,
        "relative_path": p.relative_path,
        "width": p.width,
        "height": p.height,
        "has_hq": bool(p.hq_key),
        "thumb_url": storage.signed_download_url(p.thumb_key),
        "preview_url": storage.signed_download_url(p.preview_key),
    }


def _summary(design: AlbumDesign) -> dict:
    return {
        "id": str(design.id),
        "title": design.title,
        "event_id": str(design.event_id),
        "event_title": design.event.title,
        "from_folder": design.event.album_only,
        "status": design.status,
        "page_count": len(design.pages),
        "share_token": design.share_token,
        "client_comment": design.client_comment,
        "answered_at": design.answered_at,
        "updated_at": design.updated_at,
    }


def _full(design: AlbumDesign) -> dict:
    """Everything the editor needs: the pages, and the photos the client selected (plus any
    already placed, in case the client's selection changed since)."""
    chosen = Selection.objects.for_studio(design.studio_id).filter(event=design.event)
    placed = {photo["id"] for page in design.pages for photo in page["photos"]}
    photos = Photo.objects.for_studio(design.studio_id).filter(
        event=design.event, status=Photo.Status.READY
    )
    if not design.event.album_only:  # everything in a chosen folder counts as selected
        photos = photos.filter(pk__in=chosen.values("photo_id")) | photos.filter(pk__in=placed)
    names = [page["edited"]["name"] for page in design.pages if page.get("edited")]
    return {
        **_summary(design),
        "pages": design.pages,
        "photos": [_photo(p) for p in photos.order_by("sort_order", "relative_path")],
        "watermarked": design.event.watermark_enabled,
        "art_urls": _art_urls(design.studio_id, art_files(design.pages)),
        "edited_urls": {n: storage.signed_download_url(design.edited_key(n)) for n in names},
    }


class StudioView(APIView):
    permission_classes = [IsStudioMember]

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.method != "GET":
            entitlements.require_can_work(request.studio_id)

    def designs(self):
        return AlbumDesign.objects.for_studio(self.request.studio_id).select_related("event")

    def design(self, pk) -> AlbumDesign:
        return get_object_or_404(self.designs(), pk=pk)


class DesignsView(StudioView):
    def get(self, request):
        return Response([_summary(d) for d in self.designs()[:200]])

    def post(self, request):
        """Starts an album from an event's selected photos: POST {event_id}. Or an empty one
        for photos in a folder on the studio's computer: POST {from_folder: true, title}. The
        browser then uploads them to the album's own event, which the Events page never shows."""
        if request.data.get("from_folder") is True:
            return self._from_folder(request)
        try:
            event_id = uuid.UUID(str(request.data.get("event_id")))
        except ValueError:
            return _refuse("Choose an event.")
        event = get_object_or_404(Event.objects.for_studio(request.studio_id), pk=event_id)
        if (
            not Selection.objects.for_studio(request.studio_id)
            .filter(event=event, photo__status=Photo.Status.READY)
            .exists()
        ):
            return _refuse("The client has not selected any photos in this event yet.")
        design = AlbumDesign.objects.create(
            studio_id=request.studio_id, event=event, title=event.title[:120]
        )
        record(request, "design.created", event, design.title)
        return Response(_full(design), status=201)

    def _from_folder(self, request):
        data = DesignSerializer(data={"title": request.data.get("title") or ""})
        data.is_valid(raise_exception=True)
        title = data.validated_data["title"]
        entitlements.check_event_limit(request.studio_id)
        with transaction.atomic():
            event = Event.objects.create(
                studio_id=request.studio_id, title=title, album_only=True, created_by=request.user
            )
            design = AlbumDesign.objects.create(
                studio_id=request.studio_id, event=event, title=title
            )
        record(request, "design.created", event, title)
        return Response(_full(design), status=201)


class DesignView(StudioView):
    def get(self, request, pk):
        return Response(_full(self.design(pk)))

    def patch(self, request, pk):
        design = self.design(pk)
        data = DesignSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        values = data.validated_data
        if "pages" in values:
            problem = self._problem(design, values["pages"])
            if problem:
                return _refuse(problem)
            design.pages = values["pages"]
        design.title = values.get("title", design.title)
        design.save(update_fields=["title", "pages", "updated_at"])
        return Response(_summary(design))

    def _problem(self, design, pages) -> str:
        used = {photo["id"] for page in pages for photo in page["photos"]}
        known = Photo.objects.for_studio(design.studio_id).filter(event=design.event, pk__in=used)
        if known.count() != len(used):
            return "A photo in this album is no longer in the event. Reload the page."
        if _missing_art(design.studio_id, art_files(pages) - art_files(design.pages)):
            return "A picture of the PSD template is missing. Choose the template again."
        before = {page["edited"]["name"] for page in design.pages if page.get("edited")}
        for page in pages:
            edited = page.get("edited")
            if edited and edited["name"] not in before:
                key = design.edited_key(edited["name"])
                size = storage.object_size(key)
                if not size or size > EDITED_MAX_BYTES:
                    return "The edited page was not saved. Save it again from the photo editor."
                if storage.read_prefix(key)[:3] != b"\xff\xd8\xff":
                    return "The edited page is not a JPEG picture."
        return ""

    def delete(self, request, pk):
        design = self.design(pk)
        prefix = f"{design.prefix()}/"
        event = design.event
        art = art_files(design.pages)
        if event.album_only:
            # The online copies belong to this album alone. The originals are on the computer.
            studio_id, event_id = str(event.studio_id), str(event.pk)
            with transaction.atomic():
                record(request, "design.deleted", None, design.title)
                event.delete()
                _drop_unused_art(request.studio_id, art)
                transaction.on_commit(
                    lambda: tasks.delete_event_files.defer(studio_id=studio_id, event_id=event_id)
                )
            return Response(status=status.HTTP_204_NO_CONTENT)
        record(request, "design.deleted", event, design.title)
        design.delete()
        _drop_unused_art(request.studio_id, art)
        transaction.on_commit(lambda: storage.delete_keys(storage.list_keys(prefix)))
        return Response(status=status.HTTP_204_NO_CONTENT)


class EditedPageView(StudioView):
    """POST: where to upload the finished picture of a page from the photo editor."""

    def post(self, request, pk):
        design = self.design(pk)
        name = uuid.uuid4().hex
        url = storage.signed_upload_url(design.edited_key(name), "image/jpeg")
        return Response({"name": name, "url": url})


class PreviewView(StudioView):
    """POST one page picture for the client (multipart "page", WebP). Returns its key, which
    the share request then lists in page order."""

    parser_classes = [MultiPartParser]

    def post(self, request, pk):
        design = self.design(pk)
        upload = request.FILES.get("page")
        if upload is None or upload.size > PREVIEW_MAX_BYTES:
            return _refuse("This page picture is missing or too large.")
        data = upload.read()
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(io.BytesIO(data)) as image:
                    fine = image.format == "WEBP" and max(image.size) <= PREVIEW_MAX_EDGE
                    image.load()
        except Exception:  # noqa: BLE001 - anything Pillow cannot read is not a picture
            fine = False
        if not fine:
            return _refuse("This page picture could not be read.")
        name = uuid.uuid4().hex
        storage.put_object(f"{design.prefix()}/preview/{name}.webp", data, "image/webp")
        return Response({"name": name}, status=201)


class ShareView(StudioView):
    """POST {pages: [name, ...]}: gives the client these pages. The link stays the same when
    an album is shared again. DELETE stops the link."""

    def post(self, request, pk):
        design = self.design(pk)
        if settings.REQUIRE_VERIFIED_EMAIL_TO_SHARE:
            require_verified_email(request.user)
        names = request.data.get("pages")
        try:
            names = [uuid.UUID(hex=str(n)).hex for n in names]
        except (TypeError, ValueError):
            return _refuse("Send the album's pages.")
        prefix = f"{design.prefix()}/preview/"
        keys = [f"{prefix}{n}.webp" for n in names]
        stored = set(storage.list_keys(prefix))
        if not keys or len(keys) > MAX_PAGES or not stored.issuperset(keys):
            return _refuse("Some pages did not finish uploading. Share the album again.")
        design.shared_pages = keys
        design.share_token = design.share_token or design.new_token()
        design.status = AlbumDesign.Status.SHARED
        design.shared_at = timezone.now()
        design.client_comment = ""
        design.answered_at = None
        design.save()
        record(request, "design.shared", design.event, design.title)
        if old := stored - set(keys):
            transaction.on_commit(lambda: storage.delete_keys(sorted(old)))
        return Response(_summary(design))

    def delete(self, request, pk):
        design = self.design(pk)
        design.share_token = None
        if design.status == AlbumDesign.Status.SHARED:
            design.status = AlbumDesign.Status.DRAFT
        design.save(update_fields=["share_token", "status", "updated_at"])
        record(request, "design.unshared", design.event, design.title)
        return Response(_summary(design))


class SavedView(StudioView):
    """A studio's saved items with a name and settings; saving a used name replaces it."""

    model = None
    serializer = None

    def rows(self):
        return self.model.objects.for_studio(self.request.studio_id)

    def get(self, request):
        return Response([self.answer(r) for r in self.rows()])

    def answer(self, row) -> dict:
        return {"id": str(row.id), "name": row.name, "data": row.data}

    def problem(self, data) -> str:
        return ""

    def replaced(self, old):
        pass

    def post(self, request):
        data = self.serializer(data=request.data)
        data.is_valid(raise_exception=True)
        name, values = data.validated_data["name"], data.validated_data["data"]
        if problem := self.problem(values):
            return _refuse(problem)
        row = self.rows().filter(name__iexact=name).first()
        old = row.data if row else None
        if row is None:
            if self.rows().count() >= MAX_SAVED:
                return _refuse(f"You can save up to {MAX_SAVED}. Delete one first.")
            row = self.model(studio_id=request.studio_id)
        row.name, row.data = name, values
        row.save()
        if old is not None:
            self.replaced(old)
        return Response(self.answer(row), status=201)


class SavedItemView(StudioView):
    model = None

    def delete(self, request, pk):
        row = get_object_or_404(self.model.objects.for_studio(request.studio_id), pk=pk)
        row.delete()
        self.deleted(row.data)
        return Response(status=status.HTTP_204_NO_CONTENT)

    def deleted(self, data):
        pass


class TemplatesView(SavedView):
    model, serializer = AlbumTemplate, TemplateSerializer

    def answer(self, row) -> dict:
        names = art_files(row.data["layouts"])
        return {**super().answer(row), "art_urls": _art_urls(row.studio_id, names)}

    def problem(self, data) -> str:
        if _missing_art(self.request.studio_id, art_files(data["layouts"])):
            return "Some pictures of this template did not finish uploading. Save it again."
        return ""

    def replaced(self, old):
        _drop_unused_art(self.request.studio_id, art_files(old["layouts"]))


class TemplateView(SavedItemView):
    model = AlbumTemplate

    def deleted(self, data):
        _drop_unused_art(self.request.studio_id, art_files(data["layouts"]))


class ArtView(StudioView):
    """POST {count}: where to upload what is made from a PSD template: pictures, and one file with
    its layers per page. The PSD itself stays on the studio's computer."""

    def post(self, request):
        count = request.data.get("count")
        if not isinstance(count, int) or not 1 <= count <= ART_PER_REQUEST:
            return _refuse("Send how many pictures there are.")
        prefix = _art_prefix(request.studio_id)
        names = [uuid.uuid4().hex for _ in range(count)]
        return Response(
            [
                {
                    "name": n,
                    "full": storage.signed_upload_url(f"{prefix}{n}-full.webp", "image/webp"),
                    "screen": storage.signed_upload_url(f"{prefix}{n}-screen.webp", "image/webp"),
                    "layers": storage.signed_upload_url(
                        f"{prefix}{n}-layers.bin", "application/octet-stream"
                    ),
                }
                for n in names
            ],
            status=201,
        )


class LooksView(SavedView):
    model, serializer = LookPreset, PresetSerializer


class LookView(SavedItemView):
    model = LookPreset


@method_decorator(csrf_protect, name="dispatch")
class ClientAlbumView(APIView):
    """The client's page. The secret link is the only key, so it shows page pictures only:
    no photo files, names or other details of the event."""

    permission_classes = [AllowAny]
    throttle_classes = [AlbumPreviewThrottle]

    def _find(self, token: str) -> AlbumDesign:
        return get_object_or_404(
            AlbumDesign.objects.select_related("studio").filter(studio__is_active=True),
            share_token=token.replace("\x00", ""),
        )

    def _answer(self, design: AlbumDesign) -> Response:
        response = Response(
            {
                "title": design.title,
                "studio_name": design.studio.name,
                "status": design.status,
                "comment": design.client_comment,
                "pages": [storage.signed_download_url(key) for key in design.shared_pages],
            }
        )
        response["Cache-Control"] = "no-store"
        return response

    def get(self, request, token):
        with bypass_rls():  # the studio is not known until the link is found
            return self._answer(self._find(token))

    def post(self, request, token):
        data = ClientAnswerSerializer(data=request.data)
        with bypass_rls(), transaction.atomic():
            design = self._find(token)
            data.is_valid(raise_exception=True)
            design = AlbumDesign.objects.select_for_update(of=("self",)).get(pk=design.pk)
            if design.status == AlbumDesign.Status.APPROVED:
                return _refuse("This album is already approved. Contact the studio to change it.")
            design.status = data.validated_data["answer"]
            design.client_comment = data.validated_data["comment"].strip()
            design.answered_at = timezone.now()
            design.save(update_fields=["status", "client_comment", "answered_at", "updated_at"])
            return self._answer(design)
