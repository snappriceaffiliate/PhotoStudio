import uuid

from django.conf import settings
from django.db import IntegrityError, transaction
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.accounts.permissions import (
    FieldThrottle,
    IpThrottle,
    IsStudioMember,
    require_verified_email,
)
from apps.audit.models import record
from apps.billing import entitlements
from apps.core import storage
from apps.core.tenancy import bypass_rls
from apps.core.validators import deliverable_email, single_line, whatsapp_number
from apps.events.models import Album, Event
from apps.notifications import emails
from apps.photos.models import Photo
from apps.studios.views import client_branding, studio_contact

from . import access as client_access
from . import reminders
from .models import ClientAccess, Selection, Submission

PAGE_SIZE_MAX = 200

# ---------------------------------------------------------------- studio side


class ShareRequest(serializers.Serializer):
    client_name = serializers.CharField(max_length=150, validators=[single_line])
    role = serializers.ChoiceField(
        choices=ClientAccess.Role.choices, required=False, default=ClientAccess.Role.MAIN
    )
    email = serializers.EmailField(required=False, allow_blank=True, default="")
    phone = serializers.CharField(required=False, allow_blank=True, default="", max_length=30)

    def validate_phone(self, value):
        return whatsapp_number(value) if value.strip() else ""

    def validate_email(self, value):
        if not settings.CLIENT_EMAIL_SHARING:
            return ""  # not stored, so not checked (see validate)
        return deliverable_email(value)

    def validate(self, attrs):
        if not settings.CLIENT_EMAIL_SHARING:
            # WhatsApp only: no client emails are stored or sent.
            if not attrs["phone"]:
                raise serializers.ValidationError(
                    {"phone": ["Enter the client's WhatsApp number."]}
                )
            attrs["email"] = ""
            return attrs
        if not attrs["email"] and not attrs["phone"]:
            raise serializers.ValidationError(
                {"email": ["Enter the client's email, WhatsApp number, or both."]}
            )
        return attrs


def _access_data(a: ClientAccess) -> dict:
    return {
        "id": str(a.pk),
        "client_name": a.client_name,
        "email": a.email,
        "phone": a.phone,
        "username": a.username,
        "is_active": a.is_active,
        "last_login_at": a.last_login_at,
        "created_at": a.created_at,
        "role": a.role,
        "invited_by": a.invited_by.client_name if a.invited_by_id else None,
    }


def _studio_event(request, event_id) -> Event:
    return get_object_or_404(Event.objects.for_studio(request.studio_id), pk=event_id)


class EventClientsView(APIView):
    """GET: the event's client logins. POST: share the event with a client."""

    permission_classes = [IsStudioMember]

    def get(self, request, event_id):
        event = _studio_event(request, event_id)
        accesses = ClientAccess.objects.for_studio(request.studio_id).filter(event=event)
        return Response([_access_data(a) for a in accesses])

    def post(self, request, event_id):
        event = _studio_event(request, event_id)
        data = ShareRequest(data=request.data)
        data.is_valid(raise_exception=True)
        if event.status == Event.Status.ARCHIVED:
            return Response(
                {"detail": "This event is archived."}, status=status.HTTP_400_BAD_REQUEST
            )
        entitlements.require_can_work(request.studio_id)
        if settings.REQUIRE_VERIFIED_EMAIL_TO_SHARE:
            require_verified_email(request.user)
        ready = Photo.objects.for_studio(request.studio_id).filter(
            event=event, status=Photo.Status.READY
        )
        if not ready.exists():
            return Response(
                {"detail": "Upload photos before sharing the event."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        main = None
        if data.validated_data["role"] == ClientAccess.Role.HELPER:
            main = (
                ClientAccess.objects.for_studio(request.studio_id)
                .filter(event=event, role=ClientAccess.Role.MAIN, is_active=True)
                .first()
            )
            if main is None:
                return Response(
                    {"detail": "Share the event with the main client first."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        password = client_access.generate_password()
        with transaction.atomic():
            access = ClientAccess(
                studio_id=request.studio_id,
                event=event,
                role=data.validated_data["role"],
                invited_by=main,
                client_name=data.validated_data["client_name"],
                email=data.validated_data["email"].lower(),
                phone=data.validated_data["phone"],
                username=client_access.generate_username(data.validated_data["client_name"]),
            )
            access.set_password(password)
            access.save()
            if event.status in (Event.Status.DRAFT, Event.Status.UPLOADING):
                event.status = Event.Status.SHARED
                event.save(update_fields=["status", "updated_at"])
            if access.email and settings.CLIENT_EMAIL_SHARING:  # otherwise the studio sends it
                emails.client_invitation_email(access, password)
            contact = ", ".join(c for c in (access.email, access.phone and f"+{access.phone}") if c)
            record(request, "client.shared", event, f"{access.client_name} ({contact})")
        # The password is shown once, here, and sent in the invitation email; only its hash is kept.
        return Response(
            {**_access_data(access), "password": password}, status=status.HTTP_201_CREATED
        )


class ClientAccessActionView(APIView):
    """POST /client-access/{id}/reset-password or /revoke."""

    permission_classes = [IsStudioMember]

    def post(self, request, pk, action):
        if action not in {"revoke", "reset-password"}:
            return Response(status=status.HTTP_404_NOT_FOUND)
        access = get_object_or_404(
            ClientAccess.objects.for_studio(request.studio_id).select_related("event", "studio"),
            pk=pk,
        )
        if action == "revoke":
            access.is_active = False
            access.save(update_fields=["is_active", "updated_at"])
            record(request, "client.access_turned_off", access.event, access.username)
            return Response(_access_data(access))
        entitlements.require_can_work(request.studio_id)
        if settings.REQUIRE_VERIFIED_EMAIL_TO_SHARE:
            require_verified_email(request.user)
        password = client_access.generate_password()
        access.set_password(password)
        access.is_active, access.failed_attempts, access.locked_until = True, 0, None
        access.save()
        if access.email and settings.CLIENT_EMAIL_SHARING:
            emails.client_invitation_email(access, password)
        record(request, "client.password_reset", access.event, access.username)
        return Response({**_access_data(access), "password": password})


class EventProgressView(APIView):
    permission_classes = [IsStudioMember]

    def get(self, request, event_id):
        event = _studio_event(request, event_id)
        submission = Submission.objects.for_studio(request.studio_id).filter(event=event).first()
        return Response(
            {
                "status": event.status,
                "selection_limit": event.selection_limit,
                "selected": Selection.objects.for_studio(request.studio_id)
                .filter(event=event)
                .count(),
                "submitted_at": submission.submitted_at if submission else None,
                "last_client_login": ClientAccess.objects.for_studio(request.studio_id)
                .filter(event=event)
                .exclude(last_login_at=None)
                .order_by("-last_login_at")
                .values_list("last_login_at", flat=True)
                .first(),
            }
        )


class EventReopenView(APIView):
    """Let the client change a submitted selection again."""

    permission_classes = [IsStudioMember]

    def post(self, request, event_id):
        event = _studio_event(request, event_id)
        if event.status != Event.Status.SUBMITTED:
            return Response(
                {"detail": "This selection is not submitted."}, status=status.HTTP_400_BAD_REQUEST
            )
        with transaction.atomic():
            Submission.objects.for_studio(request.studio_id).filter(event=event).delete()
            event.status = Event.Status.SHARED
            event.save(update_fields=["status", "updated_at"])
            record(request, "selection.reopened", event)
        return Response({"status": event.status})


# ---------------------------------------------------------------- client side


class ClientLoginAccountThrottle(FieldThrottle):
    scope = "client_login_account"
    field = "username"


class ClientLoginIpThrottle(IpThrottle):
    scope = "client_login_ip"


@method_decorator(csrf_protect, name="dispatch")
class ClientView(APIView):
    """Client endpoints: session-based, so CSRF is checked explicitly."""

    authentication_classes: list = []
    permission_classes = [client_access.IsClient]


class ClientLoginView(ClientView):
    permission_classes = [AllowAny]
    throttle_classes = [ClientLoginAccountThrottle, ClientLoginIpThrottle]

    def post(self, request):
        username = str(request.data.get("username", "")).strip().lower()
        password = str(request.data.get("password", ""))
        # One answer for unknown usernames, wrong passwords and locked logins, so the
        # response never confirms that a username exists.
        refused = Response(
            {
                "detail": "Username or password is incorrect. "
                "After 5 wrong tries, wait 15 minutes before trying again."
            },
            status=status.HTTP_400_BAD_REQUEST,
        )
        with bypass_rls():  # the client's studio is not known until we find the login
            access = (
                ClientAccess.objects.select_related("event", "studio")
                .filter(username=username)
                .first()
            )
            if access is None or access.is_locked:
                return refused
            if not access.check_password(password):
                access.record_failure()
                return refused
            reason = client_access.unavailable_reason(access)
            if reason:
                return Response({"detail": reason}, status=status.HTTP_403_FORBIDDEN)
            access.failed_attempts, access.locked_until = 0, None
            access.last_login_at = timezone.now()
            access.save(
                update_fields=["failed_attempts", "locked_until", "last_login_at", "updated_at"]
            )
        client_access.start_session(request, access)
        return Response({"ok": True})


class ClientLogoutView(ClientView):
    permission_classes = [AllowAny]

    def post(self, request):
        client_access.end_session(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


def _cover_url(event) -> str | None:
    """The event's first photo, large, for the gallery's opening screen."""
    key = (
        Photo.objects.for_studio(event.studio_id)
        .filter(event=event, status=Photo.Status.READY)
        .order_by("sort_order", "relative_path")
        .values_list("preview_key", flat=True)
        .first()
    )
    return storage.signed_download_url(key) if key else None


def _main_name(access: ClientAccess) -> str:
    main = access.main_client()
    return main.client_name if main else access.client_name


class ClientMeView(ClientView):
    def get(self, request):
        event = request.client.event
        albums = Album.objects.for_studio(event.studio_id).filter(event=event)
        submission = Submission.objects.for_studio(event.studio_id).filter(event=event).first()
        return Response(
            {
                "client_name": request.client.client_name,
                "role": request.client.role,
                "main_name": _main_name(request.client),
                "studio_name": request.client.studio.name,
                "event": {
                    "title": event.title,
                    "selection_limit": event.selection_limit,
                    "expires_at": event.expires_at,
                    "submitted_at": submission.submitted_at if submission else None,
                },
                "cover_url": _cover_url(event),
                "branding": client_branding(request.client.studio),
                "studio_contact": studio_contact(request.client.studio),
                "photo_count": Photo.objects.for_studio(event.studio_id)
                .filter(event=event, status=Photo.Status.READY)
                .count(),
                "selected": Selection.objects.for_studio(event.studio_id)
                .filter(event=event)
                .count(),
                "albums": [{"id": str(a.pk), "name": a.name} for a in albums],
            }
        )


class ClientPhotosView(ClientView):
    def get(self, request):
        event = request.client.event
        try:
            page = max(1, int(request.query_params.get("page", 1)))
            size = min(PAGE_SIZE_MAX, max(1, int(request.query_params.get("page_size", 60))))
        except ValueError:
            return Response({"detail": "page and page_size must be numbers."}, status=400)
        photos = Photo.objects.for_studio(event.studio_id).filter(
            event=event, status=Photo.Status.READY
        )
        album = request.query_params.get("album")
        if album:
            try:
                uuid.UUID(album)
            except ValueError:
                return Response({"detail": "album must be an album ID."}, status=400)
            photos = photos.filter(album_id=album)
        chosen = {
            photo_id: (note, access_id, name)
            for photo_id, note, access_id, name in Selection.objects.for_studio(event.studio_id)
            .filter(event=event)
            .values_list("photo_id", "note", "client_access_id", "client_access__client_name")
        }
        notes = {photo_id: c[0] for photo_id, c in chosen.items()}
        if request.query_params.get("selected") == "1":
            photos = photos.filter(pk__in=notes.keys())
        total = photos.count()
        rows = photos[(page - 1) * size : page * size]
        return Response(
            {
                "count": total,
                "next_page": page + 1 if page * size < total else None,
                "results": [
                    {
                        "id": str(p.pk),
                        "width": p.width,
                        "height": p.height,
                        "thumb_url": storage.signed_download_url(p.thumb_key),
                        "preview_url": storage.signed_download_url(p.preview_key),
                        "has_hq": event.client_hd and bool(p.hq_key),
                        "selected": p.pk in notes,
                        "note": notes.get(p.pk, ""),
                        "chosen_by": chosen[p.pk][2] if p.pk in chosen else None,
                        "chosen_by_me": p.pk in chosen and chosen[p.pk][1] == request.client.pk,
                    }
                    for p in rows
                ],
            }
        )


class ClientPhotoHqView(ClientView):
    """A signed URL for the HQ copy, asked for when the client opens the photo: clients browse
    far longer than a signed URL lasts, so one sent with the list would often have expired.
    Refused unless the studio chose to show this event in HD."""

    def get(self, request, photo_id):
        event = request.client.event
        if not event.client_hd:
            raise Http404
        photo = get_object_or_404(
            Photo.objects.for_studio(event.studio_id).exclude(hq_key=""),
            pk=photo_id,
            event=event,
            status=Photo.Status.READY,
        )
        return Response({"url": storage.signed_download_url(photo.hq_key)})


class NoteRequest(serializers.Serializer):
    note = serializers.CharField(max_length=500, allow_blank=True, required=False, default="")


def _not_theirs(client: ClientAccess, selection: Selection) -> Response | None:
    """Family helpers may change only the photos they chose themselves."""
    if client.is_main or selection.client_access_id == client.pk:
        return None
    who = selection.client_access.client_name if selection.client_access_id else "Someone else"
    return Response(
        {"detail": f"{who} chose this photo. Only they or {_main_name(client)} can change it."},
        status=status.HTTP_403_FORBIDDEN,
    )


class ClientSelectionView(ClientView):
    """PUT selects a photo (or updates its note); DELETE unselects it."""

    def _locked_event(self, request) -> Event:
        return (
            Event.objects.for_studio(request.client.studio_id)
            .select_for_update()
            .get(pk=request.client.event_id)
        )

    def put(self, request, photo_id):
        data = NoteRequest(data=request.data)
        data.is_valid(raise_exception=True)
        studio_id = request.client.studio_id
        photo = get_object_or_404(
            Photo.objects.for_studio(studio_id),
            pk=photo_id,
            event_id=request.client.event_id,
            status=Photo.Status.READY,
        )
        with transaction.atomic():
            event = self._locked_event(request)  # serialises selections so the limit holds
            if event.status == Event.Status.SUBMITTED:
                return Response(
                    {"detail": "Your selection is already submitted."},
                    status=status.HTTP_409_CONFLICT,
                )
            existing = (
                Selection.objects.for_studio(studio_id).filter(event=event, photo=photo).first()
            )
            if existing:
                refused = _not_theirs(request.client, existing)
                if refused:
                    return refused
                existing.note = data.validated_data["note"]
                existing.save(update_fields=["note", "updated_at"])
            else:
                count = Selection.objects.for_studio(studio_id).filter(event=event).count()
                if event.selection_limit and count >= event.selection_limit:
                    return Response(
                        {
                            "detail": f"You have already selected {count} photos, the most allowed for this event."
                        },
                        status=status.HTTP_409_CONFLICT,
                    )
                try:
                    with transaction.atomic():
                        Selection.objects.create(
                            studio_id=studio_id,
                            event=event,
                            photo=photo,
                            client_access=request.client,
                            note=data.validated_data["note"],
                        )
                except IntegrityError:
                    pass  # already selected from another device a moment ago
            selected = Selection.objects.for_studio(studio_id).filter(event=event).count()
        return Response(
            {"selected": True, "note": data.validated_data["note"], "selected_count": selected}
        )

    def delete(self, request, photo_id):
        studio_id = request.client.studio_id
        with transaction.atomic():
            event = self._locked_event(request)
            if event.status == Event.Status.SUBMITTED:
                return Response(
                    {"detail": "Your selection is already submitted."},
                    status=status.HTTP_409_CONFLICT,
                )
            existing = (
                Selection.objects.for_studio(studio_id)
                .filter(event=event, photo_id=photo_id)
                .select_related("client_access")
                .first()
            )
            if existing:
                refused = _not_theirs(request.client, existing)
                if refused:
                    return refused
                existing.delete()
            selected = Selection.objects.for_studio(studio_id).filter(event=event).count()
        return Response({"selected": False, "selected_count": selected})


class ClientSubmitView(ClientView):
    def post(self, request):
        if not request.client.is_main:
            return Response(
                {"detail": f"Only {_main_name(request.client)} can submit the final selection."},
                status=status.HTTP_403_FORBIDDEN,
            )
        studio_id = request.client.studio_id
        with transaction.atomic():
            event = (
                Event.objects.for_studio(studio_id)
                .select_for_update()
                .get(pk=request.client.event_id)
            )
            if event.status == Event.Status.SUBMITTED:
                return Response(
                    {"detail": "Your selection is already submitted."},
                    status=status.HTTP_409_CONFLICT,
                )
            count = Selection.objects.for_studio(studio_id).filter(event=event).count()
            if count == 0:
                return Response(
                    {"detail": "Select at least one photo first."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            submission = Submission.objects.create(
                studio_id=studio_id, event=event, client_access=request.client, photo_count=count
            )
            event.status = Event.Status.SUBMITTED
            event.save(update_fields=["status", "updated_at"])
            record(request, "selection.submitted", event, f"{count} photos", studio_id=studio_id)
            recipients = User.objects.filter(studio_id=studio_id, is_active=True).values_list(
                "email", flat=True
            )
            for email in recipients:
                emails.selection_submitted_email(email, event, count, request.client.client_name)
        return Response({"submitted_at": submission.submitted_at, "photo_count": count})


# ---------------------------------------------------------------- selection review, exports, archive


def _selection_rows(request, event) -> list:
    from .exports import Row

    selections = (
        Selection.objects.for_studio(request.studio_id)
        .filter(event=event)
        .select_related("photo", "photo__album", "client_access")
        .order_by("photo__sort_order", "photo__relative_path")
    )
    return [
        (
            s,
            Row(
                photo_id=str(s.photo_id),
                relative_path=s.photo.relative_path,
                album=s.photo.album.name if s.photo.album else "",
                note=s.note,
                selected_at=s.created_at,
            ),
        )
        for s in selections
    ]


class EventSelectionView(APIView):
    """The client's selection, for the studio to review."""

    permission_classes = [IsStudioMember]

    def get(self, request, event_id):
        event = _studio_event(request, event_id)
        results = []
        for selection, row in _selection_rows(request, event):
            photo = selection.photo
            has_images = photo.status == Photo.Status.READY
            results.append(
                {
                    "photo_id": row.photo_id,
                    "relative_path": row.relative_path,
                    "filename": row.filename,
                    "album": row.album,
                    "note": row.note,
                    "selected_at": row.selected_at,
                    "chosen_by": selection.client_access.client_name
                    if selection.client_access_id
                    else None,
                    "has_hq": has_images and bool(photo.hq_key),
                    "thumb_url": storage.signed_download_url(photo.thumb_key)
                    if has_images
                    else None,
                    "preview_url": storage.signed_download_url(photo.preview_key)
                    if has_images
                    else None,
                }
            )
        names = [r["filename"].lower() for r in results]
        return Response(
            {
                "count": len(results),
                "duplicate_filenames": sorted({n for n in names if names.count(n) > 1}),
                "results": results,
            }
        )


class EventExportView(APIView):
    permission_classes = [IsStudioMember]

    def get(self, request, event_id):
        from django.http import HttpResponse

        from . import exports

        event = _studio_event(request, event_id)
        # Not "format": Django REST Framework reserves that query parameter.
        fmt = request.query_params.get("type", "csv")
        if fmt not in exports.FORMATS:
            return Response(
                {"detail": f"type must be one of {sorted(exports.FORMATS)}"}, status=400
            )
        rows = [row for _, row in _selection_rows(request, event)]
        if not rows:
            return Response(
                {"detail": "Nothing is selected yet."}, status=status.HTTP_400_BAD_REQUEST
            )
        client = (
            ClientAccess.objects.for_studio(request.studio_id)
            .filter(event=event)
            .values_list("client_name", flat=True)
            .first()
            or "the client"
        )
        file = exports.build(fmt, event.title, client, rows)
        record(request, "selection.exported", event, f"{fmt}, {len(rows)} photos")
        response = HttpResponse(file.content, content_type=file.content_type)
        response["Content-Disposition"] = f'attachment; filename="{file.filename}"'
        return response


class EventArchiveView(APIView):
    """POST /events/{id}/archive closes the gallery; /unarchive reopens it if images remain."""

    permission_classes = [IsStudioMember]

    def post(self, request, event_id, action):
        if action not in {"archive", "unarchive"}:
            return Response(status=status.HTTP_404_NOT_FOUND)
        event = _studio_event(request, event_id)
        if action == "archive":
            if event.status != Event.Status.ARCHIVED:
                event.status, event.archived_at = Event.Status.ARCHIVED, timezone.now()
                event.save(update_fields=["status", "archived_at", "updated_at"])
                record(request, "event.archived", event)
        else:
            if event.status != Event.Status.ARCHIVED:
                return Response({"detail": "This event is not archived."}, status=400)
            entitlements.check_event_limit(request.studio_id)
            if event.photos_deleted_at:
                return Response(
                    {
                        "detail": "The images of this event were already removed; it cannot be reopened."
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            submitted = (
                Submission.objects.for_studio(request.studio_id).filter(event=event).exists()
            )
            shared = ClientAccess.objects.for_studio(request.studio_id).filter(event=event).exists()
            event.status = (
                Event.Status.SUBMITTED
                if submitted
                else Event.Status.SHARED
                if shared
                else Event.Status.UPLOADING
            )
            event.archived_at = None
            event.save(update_fields=["status", "archived_at", "updated_at"])
            record(request, "event.unarchived", event)
        return Response({"status": event.status, "archived_at": event.archived_at})


# ---- Reminders --------------------------------------------------------------------------


class RemindersView(APIView):
    """GET: clients who have not submitted and are due a reminder (see reminders.py)."""

    permission_classes = [IsStudioMember]

    def get(self, request):
        from django.db.models import Count

        due = reminders.due_reminders(ClientAccess.objects.for_studio(request.studio_id))
        event_ids = {d.access.event_id for d in due}
        chosen = dict(
            Selection.objects.for_studio(request.studio_id)
            .filter(event_id__in=event_ids)
            .values("event_id")
            .annotate(n=Count("id"))
            .values_list("event_id", "n")
        )
        results = [
            {
                "id": str(d.access.pk),
                "client_name": d.access.client_name,
                "phone": d.access.phone,
                "username": d.access.username,
                "reason": d.reason,
                "shared_at": d.access.created_at,
                "reminder_count": d.access.reminder_count,
                "last_reminded_at": d.access.last_reminded_at,
                "selected": chosen.get(d.access.event_id, 0),
                "event": {
                    "id": str(d.access.event_id),
                    "title": d.access.event.title,
                    "selection_limit": d.access.event.selection_limit,
                    "expires_at": d.access.event.expires_at,
                },
            }
            for d in due
        ]
        return Response(
            {"count": len(results), "max_reminders": reminders.MAX_REMINDERS, "results": results}
        )


class ReminderSentView(APIView):
    """POST: the studio sent (or chose to skip) this client's reminder."""

    permission_classes = [IsStudioMember]

    def post(self, request, pk):
        access = get_object_or_404(ClientAccess.objects.for_studio(request.studio_id), pk=pk)
        reminders.mark_sent(access)
        record(request, "client.reminded", event=access.event, detail=access.client_name)
        return Response(
            {"reminder_count": access.reminder_count, "last_reminded_at": access.last_reminded_at}
        )


# ---- Family helpers (the main client invites relatives from the gallery) ----------------


class FamilyInvite(serializers.Serializer):
    client_name = serializers.CharField(max_length=150, validators=[single_line])
    phone = serializers.CharField(required=False, allow_blank=True, default="", max_length=30)

    def validate_phone(self, value):
        return whatsapp_number(value) if value.strip() else ""


def _helper_data(a: ClientAccess, chosen: dict) -> dict:
    return {
        "id": str(a.pk),
        "client_name": a.client_name,
        "phone": a.phone,
        "username": a.username,
        "is_active": a.is_active,
        "last_login_at": a.last_login_at,
        "chosen": chosen.get(a.pk, 0),
    }


def _main_only(client: ClientAccess) -> Response | None:
    if client.is_main:
        return None
    return Response(
        {"detail": f"Only {_main_name(client)} can invite family."},
        status=status.HTTP_403_FORBIDDEN,
    )


class ClientFamilyView(ClientView):
    """GET: the main client's family helpers and how many photos each chose.
    POST {client_name, phone}: invite one; the new login is returned once, to send on WhatsApp."""

    def _chosen(self, client):
        from django.db.models import Count

        return dict(
            Selection.objects.for_studio(client.studio_id)
            .filter(event_id=client.event_id)
            .values("client_access_id")
            .annotate(n=Count("id"))
            .values_list("client_access_id", "n")
        )

    def _helpers(self, client):
        return ClientAccess.objects.for_studio(client.studio_id).filter(
            event_id=client.event_id, role=ClientAccess.Role.HELPER
        )

    def get(self, request):
        refused = _main_only(request.client)
        if refused:
            return refused
        chosen = self._chosen(request.client)
        return Response(
            {
                "you": {
                    "client_name": request.client.client_name,
                    "chosen": chosen.get(request.client.pk, 0),
                },
                "helpers": [_helper_data(a, chosen) for a in self._helpers(request.client)],
                "max_helpers": ClientAccess.MAX_HELPERS,
            }
        )

    def post(self, request):
        client = request.client
        refused = _main_only(client)
        if refused:
            return refused
        data = FamilyInvite(data=request.data)
        data.is_valid(raise_exception=True)
        if client.event.status == Event.Status.SUBMITTED:
            return Response(
                {"detail": "Your selection is already submitted."}, status=status.HTTP_409_CONFLICT
            )
        if self._helpers(client).filter(is_active=True).count() >= ClientAccess.MAX_HELPERS:
            return Response(
                {"detail": f"You can invite up to {ClientAccess.MAX_HELPERS} family members."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        password = client_access.generate_password()
        helper = ClientAccess(
            studio_id=client.studio_id,
            event_id=client.event_id,
            role=ClientAccess.Role.HELPER,
            invited_by=client,
            client_name=data.validated_data["client_name"],
            phone=data.validated_data["phone"],
            username=client_access.generate_username(data.validated_data["client_name"]),
        )
        helper.set_password(password)
        helper.save()
        record(
            request,
            "client.family_invited",
            client.event,
            helper.client_name,
            studio_id=client.studio_id,
        )
        return Response(
            {**_helper_data(helper, {}), "password": password}, status=status.HTTP_201_CREATED
        )


class ClientFamilyTurnOffView(ClientView):
    """POST: the main client turns off a family helper's login."""

    def post(self, request, pk):
        refused = _main_only(request.client)
        if refused:
            return refused
        helper = get_object_or_404(
            ClientAccess.objects.for_studio(request.client.studio_id),
            pk=pk,
            event_id=request.client.event_id,
            role=ClientAccess.Role.HELPER,
        )
        helper.is_active = False
        helper.save(update_fields=["is_active", "updated_at"])
        record(
            request,
            "client.family_turned_off",
            request.client.event,
            helper.client_name,
            studio_id=request.client.studio_id,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)
