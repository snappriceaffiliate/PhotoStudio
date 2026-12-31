from django.db.models.signals import pre_delete
from django.dispatch import receiver

from apps.events.models import Event

from .models import Booking
from .money import stage_of


@receiver(pre_delete, sender=Event)
def keep_stage(sender, instance, **kwargs):
    """Studios delete finished events to save space. The booking keeps the stage it reached."""
    booking = Booking.objects.select_related("event").filter(event_id=instance.pk).first()
    if booking:
        reached = stage_of(booking)
        if reached != booking.stage:
            Booking.objects.filter(pk=booking.pk).update(stage=reached)
