from django.db import migrations

from apps.core.tenancy import enable_rls

# On top of the usual tenant policy, anyone may read a live product and its photos.
# Enquiries have no such policy: only the seller's account can read them.


class Migration(migrations.Migration):
    dependencies = [("market", "0001_initial")]

    operations = [
        enable_rls("market_listing"),
        enable_rls("market_listingphoto"),
        enable_rls("market_enquiry"),
        migrations.RunSQL(
            sql=[
                "CREATE POLICY public_live ON market_listing FOR SELECT USING (status = 'live')",
                "CREATE POLICY public_live ON market_listingphoto FOR SELECT USING ("
                "EXISTS (SELECT 1 FROM market_listing l WHERE l.id = listing_id AND l.status = 'live'))",
            ],
            reverse_sql=[
                "DROP POLICY IF EXISTS public_live ON market_listingphoto",
                "DROP POLICY IF EXISTS public_live ON market_listing",
            ],
        ),
    ]
