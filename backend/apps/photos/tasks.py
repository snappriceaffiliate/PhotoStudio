import logging
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import timedelta

from django.conf import settings
from django.db.models import Max
from django.utils import timezone
from procrastinate.contrib.django import app

from apps.core import storage
from apps.core.tenancy import bypass_rls

from . import drive
from .models import DriveImport, Photo

logger = logging.getLogger(__name__)


@app.periodic(cron="30 3 * * *")  # every night at 03:30
@app.task(name="photos.cleanup_stale_uploads", queueing_lock="photos.cleanup_stale_uploads")
def cleanup_stale_uploads(timestamp: int) -> int:
    """Delete photos whose upload was abandoned (still PENDING or FAILED after 48 hours)."""
    cutoff = timezone.now() - timedelta(hours=settings.STALE_UPLOAD_HOURS)
    with bypass_rls():
        stale = Photo.objects.filter(
            status__in=[Photo.Status.PENDING, Photo.Status.FAILED], updated_at__lt=cutoff
        )
        removed = 0
        for photo in stale.iterator():
            for key in photo.stored_keys():
                storage.delete_object(key)
            photo.delete()
            removed += 1
    logger.info("Removed %s abandoned photos", removed)
    return removed


@app.periodic(cron="45 3 * * *")  # every night at 03:45
@app.task(name="photos.remove_archived_images", queueing_lock="photos.remove_archived_images")
def remove_archived_images(timestamp: int) -> int:
    """Delete stored images of events archived more than ARCHIVE_RETENTION_DAYS ago.

    Photo rows, selections and notes stay, so the selection list and exports keep working.
    """
    from apps.events.models import Event

    cutoff = timezone.now() - timedelta(days=settings.ARCHIVE_RETENTION_DAYS)
    removed = 0
    with bypass_rls():
        events = Event.objects.filter(
            status=Event.Status.ARCHIVED, archived_at__lt=cutoff, photos_deleted_at=None
        )
        for event in events:
            for photo in (
                Photo.objects.filter(event=event).exclude(status=Photo.Status.REMOVED).iterator()
            ):
                for key in photo.stored_keys():
                    storage.delete_object(key)
                photo.status = Photo.Status.REMOVED
                photo.preview_key = photo.thumb_key = photo.hq_key = ""
                photo.save(
                    update_fields=["status", "preview_key", "thumb_key", "hq_key", "updated_at"]
                )
                removed += 1
            event.photos_deleted_at = timezone.now()
            event.save(update_fields=["photos_deleted_at", "updated_at"])
    logger.info("Removed images of %s photos from archived events", removed)
    return removed


@app.task(name="photos.delete_event_files", retry=5)
def delete_event_files(studio_id: str, event_id: str) -> int:
    """Deletes every stored image of a deleted event, including unfinished uploads.

    The event's rows are already gone when this runs; the files are removed here, in the
    background, because an event can have thousands of them.
    """
    prefix = f"studios/{studio_id}/events/{event_id}/"
    keys = storage.list_keys(prefix) + storage.list_keys(f"incoming/{prefix}")
    storage.delete_keys(keys)
    logger.info("Deleted %s stored files of event %s", len(keys), event_id)
    return len(keys)


DRIVE_WORKERS = 6
MAX_LISTED_FAILURES = 100


def _import_one(file, watermark: str, key: str, hq_key: str) -> tuple[int, int, int, int | None]:
    """Fetches one photo from Drive, makes its two images and stores them. Runs in a worker
    thread and touches no database rows. The last value is the HQ copy's size, or None if it
    could not be made: the photo is still usable without it."""
    data = drive.source_image(file)
    image, width, height = drive.make_image(data, watermark)
    storage.put_object(key, image, "image/webp")
    try:
        hq_bytes = _store_hq(data, watermark, hq_key)
    except Exception as error:
        logger.warning("No HQ copy for Drive file %s: %s", file.id, error)
        hq_bytes = None
    return len(image), width, height, hq_bytes


def _store_hq(data: bytes, watermark: str, hq_key: str) -> int:
    hq = drive.make_hq_image(data, watermark)
    storage.put_object(hq_key, hq, "image/webp")
    return len(hq)


def _add_missing_hq(job: "DriveImport", files, existing: dict, watermark: str) -> None:
    """HQ copies for photos that were already in the event without one."""

    def work(file, hq_key: str) -> int:
        return _store_hq(drive.source_image(file), watermark, hq_key)

    with ThreadPoolExecutor(max_workers=DRIVE_WORKERS) as pool:
        futures = {
            pool.submit(work, file, existing[file.path].final_hq_key()): existing[file.path]
            for file in files
        }
        for future in as_completed(futures):
            photo = futures[future]
            try:
                size = future.result()
            except Exception as error:
                logger.warning("No HQ copy for photo %s: %s", photo.pk, error)
            else:
                key = photo.final_hq_key()
                if Photo.objects.filter(pk=photo.pk, status=Photo.Status.READY).update(
                    hq_key=key, hq_bytes=size
                ):
                    job.hq_added += 1
                else:  # deleted or archived meanwhile
                    storage.delete_object(key)
            job.save(update_fields=["hq_added", "updated_at"])


@app.task(name="photos.import_drive_folder")
def import_drive_folder(import_id: str) -> dict:
    """Imports every photo of a shared Google Drive folder into the event.

    Photos already in the event (same folder path) are skipped, so running the same folder
    again only adds what is new (and missing HQ copies). Progress is saved as it goes for the event page to show.
    """
    from apps.billing import entitlements
    from apps.events.models import Event

    with bypass_rls():
        job = DriveImport.objects.select_related("event").get(pk=import_id)
        event = job.event
        job.status, job.error = DriveImport.Status.RUNNING, ""
        job.save(update_fields=["status", "error", "updated_at"])
        try:
            folder_name, files = drive.list_folder(job.folder_id)
        except drive.DriveError as error:
            return _stop(job, str(error))
        except Exception:
            logger.exception("Listing Drive folder %s failed", job.folder_id)
            return _stop(job, "Could not read the folder from Google Drive. Try again later.")
        job.folder_name, job.total = folder_name[:255], len(files)
        job.save(update_fields=["folder_name", "total", "updated_at"])
        if not files:
            return _stop(job, "No photos were found in this folder.")

        photos = Photo.objects.filter(event=event)
        existing = {
            p.relative_path: p for p in photos.filter(relative_path__in=[f.path for f in files])
        }
        todo = [
            f for f in files if getattr(existing.get(f.path), "status", None) != Photo.Status.READY
        ]
        job.skipped = len(files) - len(todo)
        without_hq = [
            f
            for f in files
            if f.path in existing
            and existing[f.path].status == Photo.Status.READY
            and not existing[f.path].hq_key
        ]
        job.hq_total = len(without_hq)
        room = (
            entitlements.photo_limit(event.studio_id)
            - photos.exclude(relative_path__in=[f.path for f in todo]).count()
        )
        over_limit = todo[max(0, room) :]
        todo = todo[: max(0, room)]
        for file in over_limit:
            _failed(job, file.path, "The event has reached its photo limit.")

        next_order = (photos.aggregate(m=Max("sort_order"))["m"] or 0) + 1
        rows = {}
        for i, file in enumerate(todo):
            photo = existing.get(file.path) or Photo(
                studio_id=event.studio_id,
                event=event,
                relative_path=file.path,
                original_filename=file.path.rsplit("/", 1)[-1],
                sort_order=next_order + i,
            )
            photo.album_id, photo.status, photo.failure_reason = (
                job.album_id,
                Photo.Status.PENDING,
                "",
            )
            photo.save()
            rows[file.id] = photo
        if todo and event.status == Event.Status.DRAFT:
            event.status = Event.Status.UPLOADING
            event.save(update_fields=["status", "updated_at"])
        job.save()

        watermark = event.watermark_text.strip() if event.watermark_enabled else ""
        storage.internal_client()  # create the shared client once, before the threads use it
        with ThreadPoolExecutor(max_workers=DRIVE_WORKERS) as pool:
            futures = {
                pool.submit(
                    _import_one,
                    file,
                    watermark,
                    rows[file.id].final_key(),
                    rows[file.id].final_hq_key(),
                ): file
                for file in todo
            }
            for future in as_completed(futures):
                file, photo = futures[future], rows[futures[future].id]
                try:
                    size, width, height, hq_bytes = future.result()
                except Exception as error:
                    reason = (
                        str(error)
                        if isinstance(error, drive.DriveError)
                        else "Could not fetch this photo from Google Drive."
                    )
                    if not isinstance(error, drive.DriveError):
                        logger.warning("Drive import of %s failed: %s", file.id, error)
                    photo.status, photo.failure_reason = Photo.Status.FAILED, reason[:200]
                    _failed(job, file.path, reason)
                else:
                    photo.preview_key = photo.thumb_key = photo.final_key()
                    photo.status, photo.failure_reason, photo.source = (
                        Photo.Status.READY,
                        "",
                        Photo.Source.DRIVE,
                    )
                    photo.preview_bytes, photo.thumb_bytes = size, None
                    photo.width, photo.height = width, height
                    photo.hq_key = photo.final_hq_key() if hq_bytes else ""
                    photo.hq_bytes = hq_bytes
                    job.imported += 1
                photo.save()
                job.save(update_fields=["imported", "failed", "failures", "updated_at"])

        _add_missing_hq(job, without_hq, existing, watermark)

        job.status, job.finished_at = DriveImport.Status.DONE, timezone.now()
        job.save()
        record_summary = {"imported": job.imported, "skipped": job.skipped, "failed": job.failed}
        logger.info("Drive import %s finished: %s", job.pk, record_summary)
        return record_summary


def _failed(job: "DriveImport", path: str, reason: str) -> None:
    job.failed += 1
    if len(job.failures) < MAX_LISTED_FAILURES:
        job.failures = [*job.failures, {"path": path, "reason": reason[:200]}]


def _stop(job: "DriveImport", message: str) -> dict:
    job.status, job.error, job.finished_at = (
        DriveImport.Status.FAILED,
        message[:500],
        timezone.now(),
    )
    job.save()
    return {"error": message}
