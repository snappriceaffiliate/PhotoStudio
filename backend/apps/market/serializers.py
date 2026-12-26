from django.utils import timezone
from rest_framework import serializers

from apps.core.validators import single_line, whatsapp_number

from .models import MAX_RUPEES, Enquiry, Listing


def plain_text(value: str) -> str:
    """Several lines are fine; other control characters are not."""
    single_line(value.replace("\r\n", " ").replace("\n", " "))
    return value.replace("\r\n", "\n").strip()


def _rupees(**kwargs):
    return serializers.IntegerField(
        min_value=1,
        max_value=MAX_RUPEES,
        required=False,
        allow_null=True,
        error_messages={
            "invalid": "Enter whole rupees, for example 45000.",
            "min_value": "Enter an amount above zero.",
            "max_value": "Enter an amount up to ₹1,00,00,000.",
        },
        **kwargs,
    )


class ListingSerializer(serializers.ModelSerializer):
    """What a seller fills in. Status and approval are never set through it."""

    title = serializers.CharField(max_length=120, validators=[single_line])
    city = serializers.CharField(max_length=100, validators=[single_line])
    description = serializers.CharField(max_length=3000, allow_blank=True, required=False)
    sale_price = _rupees()
    rent_per_day = _rupees()
    deposit = _rupees()

    class Meta:
        model = Listing
        fields = [
            "title",
            "category",
            "condition",
            "description",
            "city",
            "sale_price",
            "rent_per_day",
            "deposit",
        ]

    def validate_description(self, value):
        return plain_text(value)

    def validate(self, attrs):
        def current(name):
            return attrs.get(name, getattr(self.instance, name, None))

        if current("sale_price") is None and current("rent_per_day") is None:
            raise serializers.ValidationError(
                {"sale_price": ["Enter a selling price, a rent per day, or both."]}
            )
        if current("rent_per_day") is None:
            attrs["deposit"] = None  # a deposit only makes sense for a rental
        return attrs


class EnquirySerializer(serializers.ModelSerializer):
    name = serializers.CharField(max_length=150, validators=[single_line])
    phone = serializers.CharField(max_length=30)
    message = serializers.CharField(max_length=1000, allow_blank=True, required=False)

    class Meta:
        model = Enquiry
        fields = ["kind", "name", "phone", "message", "from_date", "to_date"]

    def validate_phone(self, value):
        return whatsapp_number(value)

    def validate_message(self, value):
        return plain_text(value)

    def validate(self, attrs):
        listing = self.context["listing"]
        if attrs["kind"] == Enquiry.Kind.BUY:
            if listing.sale_price is None:
                raise serializers.ValidationError({"kind": ["This product is only for rent."]})
            attrs["from_date"] = attrs["to_date"] = None
            return attrs
        if listing.rent_per_day is None:
            raise serializers.ValidationError({"kind": ["This product is only for sale."]})
        start, end = attrs.get("from_date"), attrs.get("to_date")
        if not start:
            raise serializers.ValidationError({"from_date": ["Choose the first day you need it."]})
        if not end:
            raise serializers.ValidationError({"to_date": ["Choose the last day you need it."]})
        if start < timezone.localdate():
            raise serializers.ValidationError({"from_date": ["Choose today or a later day."]})
        if end < start:
            raise serializers.ValidationError({"to_date": ["Choose a day after the first day."]})
        return attrs
