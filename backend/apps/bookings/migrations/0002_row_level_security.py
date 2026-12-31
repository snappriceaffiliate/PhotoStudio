from django.db import migrations

from apps.core.tenancy import enable_rls


class Migration(migrations.Migration):
    dependencies = [("bookings", "0001_initial")]

    operations = [
        enable_rls("bookings_booking"),
        enable_rls("bookings_function"),
        enable_rls("bookings_instalment"),
        enable_rls("bookings_payment"),
        enable_rls("bookings_receiptcounter"),
    ]
