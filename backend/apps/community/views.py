"""The community API. Reading needs no login; writing needs a studio login or Google."""

import io
import secrets
from datetime import datetime
from urllib.parse import urlencode

from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import Count, Exists, OuterRef, Q, Value
from django.db.models.fields import BooleanField
from django.http import HttpResponseRedirect
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework import serializers
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IpThrottle
from apps.audit.models import record
from apps.billing.models import Subscription
from apps.core import storage
from apps.core.tenancy import bypass_rls
from apps.notifications.emails import community_report_email
from apps.showcase.models import PagePhoto, StudioPage
from apps.showcase.views import PHOTO_MAX_BYTES, open_webp

from . import google
from .actors import (
    SESSION_KEY,
    CommentThrottle,
    PostThrottle,
    ReportThrottle,
    actor_of,
    require_actor,
)
from .models import Comment, Like, Member, Post, PostPhoto, Report

PAGE_SIZE = 10
SMALL_EDGE = 900


def live_studios() -> dict:
    """Studios whose public page visitors can open now: published, with a running plan."""
    with bypass_rls():
        pages = {
            p.studio_id: p
            for p in StudioPage.objects.filter(
                published=True, studio__is_active=True
            ).select_related("studio")
        }
        working = {
            s.studio_id
            for s in Subscription.objects.filter(studio_id__in=pages)
            if s.access().can_work
        }
    return {pk: page for pk, page in pages.items() if pk in working}


def shown(items, live):
    """What everyone may see: not hidden, and by a live studio or a visitor in good standing."""
    return items.filter(hidden=False).filter(
        Q(member__blocked=False) | Q(studio__in=list(live), member__isnull=True)
    )


def author(item, live) -> dict:
    if item.studio_id:
        page = live.get(item.studio_id)
        return {
            "kind": "studio",
            "name": item.studio.name,
            "place": (page.areas or item.studio.city) if page else "",
            "slug": item.studio.slug if page else None,
        }
    return {"kind": "person", "name": item.member.name, "place": "", "slug": None}


def feed(request, live):
    actor = actor_of(request)
    mine = Like.objects.filter(post=OuterRef("pk"), **actor.fields) if actor else None
    return (
        shown(Post.objects.all(), live)
        .select_related("studio", "member")
        .prefetch_related("photos")
        .annotate(
            like_count=Count("likes", filter=~Q(likes__member__blocked=True), distinct=True),
            liked=Exists(mine) if actor else Value(False, output_field=BooleanField()),
        )
        .order_by("-created_at", "-id")  # counting drops the model's own order
    )


def post_data(request, posts, live) -> list[dict]:
    posts = list(posts)
    actor = actor_of(request)
    counts = dict(
        shown(Comment.objects.filter(post__in=posts), live)
        .order_by()
        .values_list("post")
        .annotate(n=Count("pk"))
    )
    return [
        {
            "id": p.pk,
            "author": author(p, live),
            "text": p.text,
            "created_at": p.created_at,
            "photos": [
                {
                    "url": storage.signed_download_url(f.key),
                    "small_url": storage.signed_download_url(f.small_key),
                    "width": f.width,
                    "height": f.height,
                }
                for f in p.photos.all()
            ],
            "likes": p.like_count,
            "liked": p.liked,
            "comments": counts.get(p.pk, 0),
            "mine": bool(actor and actor.wrote(p)),
        }
        for p in posts
    ]


def comment_data(request, c: Comment, live) -> dict:
    actor = actor_of(request)
    return {
        "id": c.pk,
        "author": author(c, live),
        "text": c.text,
        "created_at": c.created_at,
        "mine": bool(actor and actor.wrote(c)),
        "can_delete": bool(actor and (actor.wrote(c) or actor.wrote(c.post))),
    }


@method_decorator(csrf_protect, name="dispatch")
class CommunityView(APIView):
    """Public to read. Visitors have no Django login, so CSRF is checked explicitly."""

    permission_classes = [AllowAny]


def get_post(request, pk, live) -> Post:
    post = feed(request, live).filter(pk=pk).first()
    if post is None:
        raise NotFound("This post is no longer here.")
    return post


# ---- Signing in ----------------------------------------------------------------------------


def me_data(request) -> dict:
    actor = actor_of(request)
    me = None
    if actor and actor.studio:
        me = {
            "kind": "studio",
            "name": actor.studio.name,
            "can_post": actor.studio.pk in live_studios(),
        }
    elif actor:
        me = {"kind": "person", "name": actor.member.name, "can_post": True}
    return {
        "me": me,
        "google": google.configured(),
        "test_login": settings.COMMUNITY_TEST_LOGIN,
    }


def sign_in(request, google_id, name, email) -> bool:
    member, _ = Member.objects.update_or_create(
        google_id=google_id, defaults={"name": name, "email": email}
    )
    if member.blocked:
        return False
    request.session.cycle_key()  # a new session id, so an older one cannot be reused
    request.session[SESSION_KEY] = str(member.pk)
    return True


class MeView(CommunityView):
    """GET who is signed in. DELETE a visitor's account with everything they wrote."""

    def get(self, request):
        return Response(me_data(request))

    def delete(self, request):
        actor = actor_of(request)
        if actor is None or not actor.member:
            raise PermissionDenied("Only visitors can delete a community account here.")
        actor.member.delete()
        request.session.pop(SESSION_KEY, None)
        return Response(status=204)


class LogoutView(CommunityView):
    def post(self, request):
        request.session.pop(SESSION_KEY, None)
        return Response(status=204)


class TestLoginView(CommunityView):
    """A pretend visitor for trying the community on a developer's computer (DEBUG only)."""

    def post(self, request):
        if not settings.COMMUNITY_TEST_LOGIN:
            raise NotFound()
        sign_in(request, "test-visitor", "Test Visitor", "visitor@example.test")
        return Response(me_data(request))


def safe_next(value) -> str:
    """Only back to our own public screens, so the link cannot send people elsewhere."""
    value = str(value or "")
    good = value == "/community" or value.startswith(("/community/", "/s/"))
    return value if good and not set(value) & set("\\\r\n?#") else "/community"


class GoogleIpThrottle(IpThrottle):
    scope = "google_login_ip"


class GoogleStartView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [GoogleIpThrottle]

    def get(self, request):
        if not google.configured():
            raise NotFound()
        url, kept = google.begin()
        request.session["google_login"] = {**kept, "next": safe_next(request.GET.get("next"))}
        return HttpResponseRedirect(url)


class GoogleCallbackView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        kept = request.session.pop("google_login", None)
        back = kept["next"] if kept else "/community"

        def leave(problem=""):
            return HttpResponseRedirect(
                f"{back}?{urlencode({'login': problem})}" if problem else back
            )

        if request.GET.get("error"):  # they pressed Cancel
            return leave()
        state, code = request.GET.get("state", ""), request.GET.get("code", "")
        if not (kept and code and secrets.compare_digest(state.encode(), kept["state"].encode())):
            return leave("failed")
        try:
            person = google.finish(code, kept)
        except google.GoogleError:
            return leave("failed")
        return leave("" if sign_in(request, **person) else "blocked")


# ---- Posts ---------------------------------------------------------------------------------


def clean_text(request, limit: int, required: bool) -> str:
    field = serializers.CharField(max_length=limit, allow_blank=not required, required=False)
    try:
        return field.run_validation(request.data.get("text") or "")
    except serializers.ValidationError as error:
        raise ValidationError({"text": error.detail}) from None


def _small(image) -> bytes:
    image = image.copy()
    image.thumbnail((SMALL_EDGE, SMALL_EDGE))
    out = io.BytesIO()
    image.save(out, "WEBP", quality=72)
    return out.getvalue()


class PostsView(CommunityView):
    """GET ?by=studios|people &studio=<slug> &before=<cursor>. POST text and photos."""

    parser_classes = [MultiPartParser, JSONParser]
    throttle_classes = [PostThrottle]

    def get(self, request):
        live = live_studios()
        posts = feed(request, live)
        if request.GET.get("by") == "studios":
            posts = posts.filter(studio__isnull=False)
        elif request.GET.get("by") == "people":
            posts = posts.filter(member__isnull=False)
        if slug := request.GET.get("studio"):
            posts = posts.filter(studio__slug=slug)
        if before := request.GET.get("before"):
            try:
                at, _, pk = before.partition("_")
                at = datetime.fromisoformat(at)
                posts = posts.filter(Q(created_at__lt=at) | Q(created_at=at, pk__lt=pk))
                page = list(posts[: PAGE_SIZE + 1])
            except (ValueError, TypeError, DjangoValidationError):
                raise ValidationError({"detail": "Reload the page to see more."}) from None
        else:
            page = list(posts[: PAGE_SIZE + 1])
        more, page = len(page) > PAGE_SIZE, page[:PAGE_SIZE]
        cursor = f"{page[-1].created_at.isoformat()}_{page[-1].pk}" if more else None
        return Response({"results": post_data(request, page, live), "next": cursor})

    def post(self, request):
        actor = require_actor(request)
        live = live_studios()
        uploads = request.FILES.getlist("photos")
        if uploads and not actor.studio:
            raise PermissionDenied("Only studios can add photos.")
        if actor.studio and actor.studio.pk not in live:
            raise PermissionDenied(
                "Publish your public page first (Settings, Public page), so people can see "
                "who posted."
            )
        text = clean_text(request, 2000, required=not uploads)
        if len(uploads) > PostPhoto.MAX_PER_POST:
            raise ValidationError({"photos": [f"Add up to {PostPhoto.MAX_PER_POST} photos."]})
        if any(u.size > PHOTO_MAX_BYTES for u in uploads):
            raise ValidationError({"photos": ["Each photo must be under 450 KB after resizing."]})
        files = [(data, open_webp(data)) for data in (u.read() for u in uploads)]
        with transaction.atomic():
            post = Post.objects.create(text=text, **actor.fields)
            for position, (data, image) in enumerate(files):
                photo = PostPhoto(
                    post=post,
                    key=f"studios/{actor.studio.pk}/posts/{secrets.token_hex(8)}.webp",
                    width=image.width,
                    height=image.height,
                    position=position,
                )
                storage.put_object(photo.key, data, "image/webp")
                storage.put_object(photo.small_key, _small(image), "image/webp")
                photo.save()
            if actor.studio:
                record(request, "community.post", detail=text[:80] or f"{len(files)} photos")
        return Response(post_data(request, [get_post(request, post.pk, live)], live)[0], status=201)


class PostView(CommunityView):
    def get(self, request, pk):
        live = live_studios()
        return Response(post_data(request, [get_post(request, pk, live)], live)[0])

    def delete(self, request, pk):
        actor = require_actor(request)
        post = Post.objects.filter(pk=pk).prefetch_related("photos").first()
        if post is None or not actor.wrote(post):
            raise NotFound("This post is no longer here.")
        keys = [k for f in post.photos.all() for k in (f.key, f.small_key)]
        post.delete()
        if keys:
            storage.delete_keys(keys)
        return Response(status=204)


class LikeView(CommunityView):
    """PUT {liked: true|false}."""

    throttle_classes = [CommentThrottle]

    def put(self, request, pk):
        actor = require_actor(request)
        live = live_studios()
        post = get_post(request, pk, live)
        if request.data.get("liked") is True:
            try:
                with transaction.atomic():
                    Like.objects.get_or_create(post=post, **actor.fields)
            except IntegrityError:
                pass  # two taps at once: it is liked either way
        else:
            Like.objects.filter(post=post, **actor.fields).delete()
        fresh = get_post(request, pk, live)
        return Response({"liked": fresh.liked, "likes": fresh.like_count})


class CommentsView(CommunityView):
    throttle_classes = [CommentThrottle]
    MAX = 200

    def get(self, request, pk):
        live = live_studios()
        post = get_post(request, pk, live)
        found = shown(post.comments.all(), live).select_related("studio", "member", "post")
        newest = list(found.order_by("-created_at")[: self.MAX])
        return Response({"results": [comment_data(request, c, live) for c in reversed(newest)]})

    def post(self, request, pk):
        actor = require_actor(request)
        live = live_studios()
        post = get_post(request, pk, live)
        if actor.studio and actor.studio.pk not in live:
            raise PermissionDenied(
                "Publish your public page first (Settings, Public page), so people can see "
                "who is writing."
            )
        comment = Comment.objects.create(
            post=post, text=clean_text(request, 1000, required=True), **actor.fields
        )
        return Response(comment_data(request, comment, live), status=201)


class CommentView(CommunityView):
    """DELETE: by its writer, or by the writer of the post it is under."""

    def delete(self, request, pk):
        actor = require_actor(request)
        comment = Comment.objects.filter(pk=pk).select_related("post").first()
        if comment is None or not (actor.wrote(comment) or actor.wrote(comment.post)):
            raise NotFound("This comment is no longer here.")
        comment.delete()
        return Response(status=204)


class ReportView(CommunityView):
    """POST {post: id} or {comment: id}, with an optional reason. After reports from three
    different people the item is hidden until PickSnap checks it in the admin."""

    throttle_classes = [ReportThrottle]

    def post(self, request):
        actor = require_actor(request)
        live = live_studios()
        kind = "comment" if request.data.get("comment") else "post"
        try:
            pk = serializers.UUIDField().run_validation(request.data.get(kind))
            reason = serializers.CharField(max_length=300, allow_blank=True).run_validation(
                request.data.get("reason") or ""
            )
        except serializers.ValidationError as error:
            raise ValidationError({"detail": "Could not send this report."}) from error
        model = Comment if kind == "comment" else Post
        with transaction.atomic():
            item = shown(model.objects.all(), live).filter(pk=pk).first()
            if item is None:
                raise NotFound("This is no longer here.")
            model.objects.select_for_update().get(pk=pk)  # count reports one at a time
            _, new = Report.objects.get_or_create(
                **{kind: item}, **actor.fields, defaults={"reason": reason}
            )
            count = item.reports.count()
            if new and not item.approved:
                if count >= Report.HIDE_AT:
                    model.objects.filter(pk=pk).update(hidden=True)
                if count in (1, Report.HIDE_AT):
                    community_report_email(kind, item, reason, hidden=count >= Report.HIDE_AT)
        return Response({"sent": True}, status=201)


# ---- Studios -------------------------------------------------------------------------------


class StudiosView(CommunityView):
    """Live studios, best first: those PickSnap features, then the most liked, then the most
    recently updated. ?top=8 limits the list; ?q= searches names and cities."""

    def get(self, request):
        live = live_studios()
        pages = list(live.values())
        if words := request.GET.get("q", "").strip().lower()[:100]:
            pages = [
                p for p in pages if words in f"{p.studio.name} {p.areas} {p.studio.city}".lower()
            ]
        likes = dict(
            Like.objects.filter(post__studio__in=live, post__hidden=False)
            .exclude(member__blocked=True)
            .values_list("post__studio")
            .annotate(n=Count("pk"))
        )
        pages.sort(
            key=lambda p: (p.featured, likes.get(p.studio_id, 0), p.updated_at), reverse=True
        )
        total = len(pages)
        top = request.GET.get("top", "")
        pages = pages[: int(top) if top.isdigit() and 0 < int(top) <= 100 else 100]
        with bypass_rls():
            covers = {}
            for photo in PagePhoto.objects.filter(studio__in=[p.studio_id for p in pages]):
                covers.setdefault(photo.studio_id, photo)
        return Response(
            {
                "total": total,
                "results": [
                    {
                        "name": p.studio.name,
                        "slug": p.studio.slug,
                        "place": p.areas or p.studio.city,
                        "starting_price": p.starting_price,
                        "services": p.services[:3],
                        "cover": storage.signed_download_url(covers[p.studio_id].preview_key)
                        if p.studio_id in covers
                        else None,
                    }
                    for p in pages
                ],
            }
        )
