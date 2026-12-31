from django.db import migrations

from apps.core.tenancy import enable_rls


class Migration(migrations.Migration):
    dependencies = [("bookings", "0003_payment_reminders")]

    operations = [
        enable_rls("bookings_paymentsettings"),
        enable_rls("bookings_paymentreminder"),
    ]
