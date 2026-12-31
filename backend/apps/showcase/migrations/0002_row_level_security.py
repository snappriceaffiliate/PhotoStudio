from django.db import migrations

from apps.core.tenancy import enable_rls


class Migration(migrations.Migration):
    dependencies = [("showcase", "0001_studio_page")]

    operations = [enable_rls("showcase_studiopage"), enable_rls("showcase_pagephoto")]
