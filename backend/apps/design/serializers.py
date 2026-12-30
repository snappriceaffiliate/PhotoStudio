"""Checks the layouts the browser sends, so stored pages can always be drawn again."""

from rest_framework import serializers

from .models import AlbumDesign

MAX_PAGES = 80
MAX_SLOTS = 40
MAX_ART = 45
ART_NAME = r"^[0-9a-f]{32}$"


def art_files(pages: list[dict]) -> set[str]:
    """The stored files of PSD templates used by pages (or by a template's layouts): each picture
    in two sizes, and the PSD's own layers for the photo editor."""
    names = {a["name"] for p in pages for a in p.get("art") or []}
    names |= {s["mask"] for p in pages for s in p["slots"] if s.get("mask")}
    files = {f"{n}-{size}.webp" for n in names for size in ("full", "screen")}
    return files | {f"{p['layers']}-layers.bin" for p in pages if p.get("layers")}


class Num(serializers.FloatField):
    """A finite number within limits (JSON also lets NaN and Infinity through)."""

    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        if value != value or value in (float("inf"), float("-inf")):
            self.fail("invalid")
        return round(value, 5)


class LookSerializer(serializers.Serializer):
    exposure = Num(min_value=-100, max_value=100, default=0)
    contrast = Num(min_value=-100, max_value=100, default=0)
    highlights = Num(min_value=-100, max_value=100, default=0)
    shadows = Num(min_value=-100, max_value=100, default=0)
    warmth = Num(min_value=-100, max_value=100, default=0)
    saturation = Num(min_value=-100, max_value=100, default=0)
    skin = Num(min_value=0, max_value=100, default=0)
    vignette = Num(min_value=0, max_value=100, default=0)
    auto = Num(min_value=0, max_value=100, default=0)


class ArtSerializer(serializers.Serializer):
    """A picture from a studio's PSD template: the page's background, or a decoration that lies
    over photos. Everything on a page is drawn in the order of `z`."""

    name = serializers.RegexField(ART_NAME)
    x = Num(min_value=0, max_value=1)
    y = Num(min_value=0, max_value=1)
    w = Num(min_value=0, max_value=1)
    h = Num(min_value=0, max_value=1)
    z = serializers.IntegerField(min_value=0, max_value=1000)


class SlotSerializer(serializers.Serializer):
    """A photo frame, in fractions of the open spread."""

    # From a PSD: the drawing order, and a picture of the frame's shape if it is no rectangle.
    z = serializers.IntegerField(min_value=0, max_value=1000, required=False)
    mask = serializers.RegexField(ART_NAME, required=False)

    x = Num(min_value=0, max_value=1)
    y = Num(min_value=0, max_value=1)
    w = Num(min_value=0.02, max_value=1)
    h = Num(min_value=0.02, max_value=1)


class PlacedPhotoSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    # Which part of the photo shows: the centre (0 to 1) and how far it is zoomed in.
    cx = Num(min_value=0, max_value=1, default=0.5)
    cy = Num(min_value=0, max_value=1, default=0.5)
    zoom = Num(min_value=1, max_value=5, default=1)
    look = LookSerializer()


class StyleSerializer(serializers.Serializer):
    background = serializers.RegexField(r"^#[0-9a-fA-F]{6}$")
    gap = Num(min_value=0, max_value=0.1)
    radius = Num(min_value=0, max_value=0.1)
    border = Num(min_value=0, max_value=0.03)
    border_color = serializers.RegexField(r"^#[0-9a-fA-F]{6}$")


class EditedSerializer(serializers.Serializer):
    name = serializers.RegexField(r"^[0-9a-f]{32}$")
    width = serializers.IntegerField(min_value=1, max_value=20000)
    height = serializers.IntegerField(min_value=1, max_value=20000)


class PageSerializer(serializers.Serializer):
    id = serializers.RegexField(r"^[A-Za-z0-9-]{1,40}$")
    slots = SlotSerializer(many=True, max_length=MAX_SLOTS)
    photos = PlacedPhotoSerializer(many=True, max_length=MAX_SLOTS, allow_null=False)
    style = StyleSerializer()
    edited = EditedSerializer(required=False, allow_null=True)
    art = ArtSerializer(many=True, max_length=MAX_ART, required=False)
    layers = serializers.RegexField(ART_NAME, required=False)

    def validate(self, attrs):
        if len(attrs["photos"]) > len(attrs["slots"]):
            raise serializers.ValidationError("A page has more photos than frames.")
        return attrs


class DesignSerializer(serializers.Serializer):
    """Both are optional; not `partial`, which would skip the defaults inside a page too."""

    title = serializers.CharField(max_length=120, required=False)
    pages = PageSerializer(many=True, max_length=MAX_PAGES, required=False)

    def validate_pages(self, pages):
        for page in pages:
            for photo in page["photos"]:
                photo["id"] = str(photo["id"])
        return pages


class LayoutSerializer(serializers.Serializer):
    slots = SlotSerializer(many=True, min_length=1, max_length=MAX_SLOTS)
    art = ArtSerializer(many=True, max_length=MAX_ART, required=False)
    layers = serializers.RegexField(ART_NAME, required=False)


class TemplateDataSerializer(serializers.Serializer):
    style = StyleSerializer()
    layouts = LayoutSerializer(many=True, min_length=1, max_length=40)


class TemplateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=60)
    data = TemplateDataSerializer()


class PresetSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=60)
    data = LookSerializer()


class ClientAnswerSerializer(serializers.Serializer):
    answer = serializers.ChoiceField([AlbumDesign.Status.APPROVED, AlbumDesign.Status.CHANGES])
    comment = serializers.CharField(max_length=2000, allow_blank=True, default="")

    def validate(self, attrs):
        if attrs["answer"] == AlbumDesign.Status.CHANGES and not attrs["comment"].strip():
            raise serializers.ValidationError(
                {"comment": ["Tell the studio what you would like changed."]}
            )
        return attrs
