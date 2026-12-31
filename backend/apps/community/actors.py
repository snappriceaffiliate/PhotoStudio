"""Who is acting in the community: a studio (its normal login) or a visitor (Google)."""

from dataclasses import dataclass

from rest_framework.exceptions import NotAuthenticated
from rest_framework.throttling import SimpleRateThrottle

from apps.accounts.permissions import require_verified_email
from apps.studios.models import Studio

from .models import Member

SESSION_KEY = "community_member_id"


@dataclass
class Actor:
    studio: Studio | None = None
    member: Member | None = None

    @property
    def fields(self) -> dict:
        return {"studio": self.studio, "member": self.member}

    @property
    def key(self) -> str:
        return f"studio-{self.studio.pk}" if self.studio else f"member-{self.member.pk}"

    def wrote(self, item) -> bool:
        if self.studio:
            return item.studio_id == self.studio.pk
        return item.member_id == self.member.pk


def actor_of(request) -> Actor | None:
    if hasattr(request, "_community_actor"):
        return request._community_actor
    actor = None
    user = request.user
    if user.is_authenticated:
        if user.studio_id and user.studio.is_active:
            actor = Actor(studio=user.studio)
    elif member_id := request.session.get(SESSION_KEY):
        member = Member.objects.filter(pk=member_id, blocked=False).first()
        actor = Actor(member=member) if member else None
    request._community_actor = actor
    return actor


def require_actor(request) -> Actor:
    actor = actor_of(request)
    if actor is None:
        raise NotAuthenticated("Sign in to do this.")
    if actor.studio:
        require_verified_email(request.user)
    return actor


class ActorThrottle(SimpleRateThrottle):
    """Counts writes per studio or visitor."""

    def get_cache_key(self, request, view):
        if request.method not in ("POST", "PUT"):
            return None
        actor = actor_of(request)
        return actor and self.cache_format % {"scope": self.scope, "ident": actor.key}


class PostThrottle(ActorThrottle):
    scope = "community_post"


class CommentThrottle(ActorThrottle):
    scope = "community_comment"


class ReportThrottle(ActorThrottle):
    scope = "community_report"
