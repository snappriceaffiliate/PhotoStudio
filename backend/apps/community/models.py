"""The public community: posts, comments and likes by studios and by visitors.

Everything here is public by design, so these tables have no row-level security. A studio
acts under its studio's name, using its normal login. A visitor (Member) signs in with Google
and has no access to anything else in PickSnap.
"""

from django.db import models
from django.db.models import Q

from apps.core.models import TimestampedModel

ONE_AUTHOR = Q(studio__isnull=False, member__isnull=True) | Q(
    studio__isnull=True, member__isnull=False
)


class Member(TimestampedModel):
    google_id = models.CharField(max_length=255, unique=True)
    name = models.CharField(max_length=150)
    email = models.EmailField(help_text="Never shown to anyone in the community.")
    blocked = models.BooleanField(default=False, help_text="Hides everything they wrote.")

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return self.name


class Authored(TimestampedModel):
    studio = models.ForeignKey(
        "studios.Studio", null=True, blank=True, on_delete=models.CASCADE, related_name="+"
    )
    member = models.ForeignKey(
        Member, null=True, blank=True, on_delete=models.CASCADE, related_name="+"
    )

    class Meta:
        abstract = True


class Moderated(Authored):
    hidden = models.BooleanField(default=False)
    approved = models.BooleanField(
        default=False, help_text="Checked by PickSnap: reports no longer hide it."
    )

    class Meta:
        abstract = True


class Post(Moderated):
    text = models.TextField(max_length=2000, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["-created_at", "-id"], name="community_newest")]
        constraints = [models.CheckConstraint(condition=ONE_AUTHOR, name="post_one_author")]

    def __str__(self) -> str:
        return self.text[:60] or "Photos"


class PostPhoto(models.Model):
    MAX_PER_POST = 6

    post = models.ForeignKey(Post, on_delete=models.CASCADE, related_name="photos")
    key = models.CharField(max_length=200)
    width = models.PositiveIntegerField()
    height = models.PositiveIntegerField()
    position = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["position"]

    def __str__(self) -> str:
        return self.key

    @property
    def small_key(self) -> str:
        return self.key.removesuffix(".webp") + "-small.webp"


class Comment(Moderated):
    post = models.ForeignKey(Post, on_delete=models.CASCADE, related_name="comments")
    text = models.TextField(max_length=1000)

    class Meta:
        ordering = ["created_at"]
        constraints = [models.CheckConstraint(condition=ONE_AUTHOR, name="comment_one_author")]

    def __str__(self) -> str:
        return self.text[:60]


class Like(Authored):
    post = models.ForeignKey(Post, on_delete=models.CASCADE, related_name="likes")

    class Meta:
        constraints = [
            models.CheckConstraint(condition=ONE_AUTHOR, name="like_one_author"),
            models.UniqueConstraint(fields=["post", "studio"], name="like_once_per_studio"),
            models.UniqueConstraint(fields=["post", "member"], name="like_once_per_member"),
        ]


class Report(Authored):
    """Someone says a post or comment should not be here."""

    HIDE_AT = 3  # different reporters, until PickSnap checks it

    post = models.ForeignKey(
        Post, null=True, blank=True, on_delete=models.CASCADE, related_name="reports"
    )
    comment = models.ForeignKey(
        Comment, null=True, blank=True, on_delete=models.CASCADE, related_name="reports"
    )
    reason = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.CheckConstraint(condition=ONE_AUTHOR, name="report_one_author"),
            models.UniqueConstraint(
                fields=["post", "comment", "studio", "member"],
                name="report_once",
                nulls_distinct=False,
            ),
        ]
