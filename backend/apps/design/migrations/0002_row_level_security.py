from django.db import migrations

from apps.core.tenancy import enable_rls


class Migration(migrations.Migration):
    dependencies = [("design", "0001_initial")]

    operations = [
        enable_rls("design_albumdesign"),
        enable_rls("design_albumtemplate"),
        enable_rls("design_lookpreset"),
    ]
