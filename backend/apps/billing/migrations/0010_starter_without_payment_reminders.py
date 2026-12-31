"""Automatic payment reminder emails come with the Studio and Pro plans. Owners can change
this per plan in the admin (Billing > Plans)."""

from django.db import migrations


def set_starter(value):
    def run(apps, schema_editor):
        plans = apps.get_model("billing", "Plan").objects
        plans.filter(code="starter").update(payment_reminders=value)

    return run


class Migration(migrations.Migration):
    dependencies = [("billing", "0009_payment_reminders")]

    operations = [migrations.RunPython(set_starter(False), set_starter(True))]
