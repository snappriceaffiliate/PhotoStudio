import logging
from datetime import timedelta

from django.utils import timezone
from procrastinate.contrib.django import app

from . import collect
from .models import Snapshot

logger = logging.getLogger(__name__)

KEEP_HOURS_FOR = timedelta(days=30)


@app.periodic(cron="5 * * * *")
@app.task(name="tracking.measure_hour", queueing_lock="tracking.measure_hour")
def measure_hour(timestamp: int) -> None:
    Snapshot.objects.create(kind=Snapshot.Kind.HOUR, data=collect.hour())
    Snapshot.objects.filter(
        kind=Snapshot.Kind.HOUR, at__lt=timezone.now() - KEEP_HOURS_FOR
    ).delete()


@app.periodic(cron="20 */6 * * *")
@app.task(name="tracking.measure_all", queueing_lock="tracking.measure_all")
def measure_all(timestamp: int) -> None:
    data = collect.full()
    Snapshot.objects.create(kind=Snapshot.Kind.FULL, data=data)
    logger.info("Measured %s stored files", data["files"]["files"])
