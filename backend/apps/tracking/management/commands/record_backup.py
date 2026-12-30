from django.core.management.base import BaseCommand

from apps.tracking.models import Snapshot


class Command(BaseCommand):
    help = "Tells the tracking dashboard that a database backup finished (deploy/backup.sh)."

    def add_arguments(self, parser):
        parser.add_argument("--bytes", type=int, required=True)

    def handle(self, *args, **options):
        Snapshot.objects.create(kind=Snapshot.Kind.BACKUP, data={"bytes": options["bytes"]})
