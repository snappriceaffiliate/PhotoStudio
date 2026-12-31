import re

from django.utils import timezone
from rest_framework import serializers

from apps.bookings.serializers import Rupees
from apps.core.validators import deliverable_email, single_line, whatsapp_number
from apps.studios.models import Studio

from .models import SERVICES, StudioPage

SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")


class PageSerializer(serializers.ModelSerializer):
    about = serializers.CharField(max_length=1000, allow_blank=True, required=False)
    services = serializers.ListField(
        child=serializers.ChoiceField(choices=SERVICES), required=False, max_length=len(SERVICES)
    )
    areas = serializers.CharField(
        max_length=200, allow_blank=True, required=False, validators=[single_line]
    )
    starting_price = Rupees(allow_null=True, required=False)
    slug = serializers.CharField(max_length=60, required=False)

    class Meta:
        model = StudioPage
        fields = ["about", "services", "areas", "starting_price", "slug"]

    def validate_services(self, value):
        return [s for s in SERVICES if s in value]

    def validate_slug(self, value):
        value = value.strip().lower()
        if len(value) < 3 or not SLUG.match(value):
            raise serializers.ValidationError(
                "Use at least 3 small letters or numbers, with single hyphens between words."
            )
        if Studio.objects.filter(slug=value).exclude(pk=self.context["studio_id"]).exists():
            raise serializers.ValidationError("Another studio uses this address. Try another.")
        return value


class EnquirySerializer(serializers.Serializer):
    name = serializers.CharField(
        max_length=150, validators=[single_line], error_messages={"blank": "Enter your name."}
    )
    phone = serializers.CharField(
        max_length=30, error_messages={"blank": "Enter your WhatsApp number."}
    )
    email = serializers.EmailField(allow_blank=True, required=False)
    occasion = serializers.CharField(
        max_length=60, allow_blank=True, required=False, validators=[single_line]
    )
    date = serializers.DateField(allow_null=True, required=False)
    venue = serializers.CharField(
        max_length=200, allow_blank=True, required=False, validators=[single_line]
    )
    message = serializers.CharField(max_length=1000, allow_blank=True, required=False)

    def validate_phone(self, value):
        return whatsapp_number(value)

    def validate_email(self, value):
        return deliverable_email(value)

    def validate_date(self, value):
        if value and value < timezone.localdate():
            raise serializers.ValidationError("Choose today or a later date.")
        return value
