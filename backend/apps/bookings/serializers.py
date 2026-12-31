import re

from django.utils import timezone
from rest_framework import serializers

from apps.core.validators import deliverable_email, single_line, whatsapp_number

from .models import MAX_RUPEES, Booking, Function, Instalment, Payment, PaymentSettings


class Rupees(serializers.IntegerField):
    def __init__(self, **kwargs):
        super().__init__(
            min_value=1,
            max_value=MAX_RUPEES,
            error_messages={
                "invalid": "Enter whole rupees, for example 25000.",
                "min_value": "Enter an amount above zero.",
                "max_value": "That amount is too large.",
            },
            **kwargs,
        )


class FunctionSerializer(serializers.ModelSerializer):
    name = serializers.CharField(max_length=120, validators=[single_line])
    venue = serializers.CharField(
        max_length=200, allow_blank=True, required=False, validators=[single_line]
    )

    class Meta:
        model = Function
        fields = ["id", "name", "date", "venue"]


class BookingSerializer(serializers.ModelSerializer):
    client_name = serializers.CharField(
        max_length=150,
        validators=[single_line],
        error_messages={"blank": "Enter the client's name."},
    )
    phone = serializers.CharField(max_length=30, allow_blank=True, required=False)
    other_phone = serializers.CharField(max_length=30, allow_blank=True, required=False)
    package = serializers.CharField(
        max_length=200, allow_blank=True, required=False, validators=[single_line]
    )
    price = Rupees(allow_null=True, required=False)
    functions = FunctionSerializer(many=True, required=False)

    class Meta:
        model = Booking
        fields = [
            "client_name",
            "phone",
            "other_phone",
            "email",
            "package",
            "price",
            "notes",
            "stage",
            "functions",
        ]

    def validate_phone(self, value):
        return whatsapp_number(value) if value.strip() else ""

    validate_other_phone = validate_phone

    def validate_email(self, value):
        return deliverable_email(value)

    def validate_functions(self, value):
        if len(value) > Function.MAX_PER_BOOKING:
            raise serializers.ValidationError(
                f"Add up to {Function.MAX_PER_BOOKING} functions for one client."
            )
        return value


class InstalmentSerializer(serializers.ModelSerializer):
    label = serializers.CharField(max_length=120, validators=[single_line])
    amount = Rupees()

    class Meta:
        model = Instalment
        fields = ["label", "amount", "due_on"]


class PaymentSerializer(serializers.ModelSerializer):
    amount = Rupees()
    note = serializers.CharField(
        max_length=200, allow_blank=True, required=False, validators=[single_line]
    )

    class Meta:
        model = Payment
        fields = ["id", "receipt_no", "amount", "received_on", "method", "note", "cancelled_at"]
        read_only_fields = ["id", "receipt_no", "cancelled_at"]

    def validate_received_on(self, value):
        if value > timezone.localdate():
            raise serializers.ValidationError("Choose today or an earlier date.")
        return value


UPI_ID = re.compile(r"^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9]{1,30}$")


class PaymentSettingsSerializer(serializers.ModelSerializer):
    upi_id = serializers.CharField(max_length=100, allow_blank=True, required=False)

    class Meta:
        model = PaymentSettings
        fields = ["upi_id", "email_clients"]

    def validate_upi_id(self, value):
        value = value.strip()
        if value and not UPI_ID.match(value):
            raise serializers.ValidationError(
                "Enter a UPI ID like yourstudio@okhdfcbank, not a phone number or link."
            )
        return value
