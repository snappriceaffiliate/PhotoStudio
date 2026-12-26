"""Reading a shared Google Drive folder and turning its photos into PickSnap images.

Only folders shared as "Anyone with the link" can be read: the server uses an API key
(GOOGLE_API_KEY), not the studio's Google account. For each photo Google already has a
smaller copy (`thumbnailLink`), so the full original is never downloaded unless Google has
no such copy. The images are then made the same way the browser makes them on upload: a small
WebP under MAX_IMAGE_BYTES and an HQ one under MAX_HQ_BYTES, both with the event's watermark.
"""

import io
import json
import math
import re
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass

from django.conf import settings
from PIL import Image, ImageDraw, ImageFont, ImageOps

API = "https://www.googleapis.com/drive/v3/files"
FOLDER = "application/vnd.google-apps.folder"
SHORTCUT = "application/vnd.google-apps.shortcut"
MAX_FILES = 20_000
MAX_DOWNLOAD_BYTES = 40 * 1024 * 1024
TIMEOUT = 30

IMAGE_LONG_EDGE = 1200
# (long edge, WebP quality) tried in order until the image fits. Small files matter more than
# clarity, but a photo shrunk too far is hard to judge, so quality drops before size does.
ATTEMPTS = (
    (1200, 75), (1200, 60), (1200, 50), (1200, 42),
    (1000, 42), (1000, 35), (880, 35), (880, 30),
    (760, 30), (640, 28), (560, 25), (480, 22), (400, 20),
)  # fmt: skip
# The HQ copy is for judging faces and focus, so its quality never drops far.
HQ_LONG_EDGE = 2048
HQ_ATTEMPTS = (
    (2048, 82), (2048, 74), (2048, 66), (2048, 58),
    (1800, 60), (1600, 60), (1600, 50), (1600, 40), (1400, 35), (1200, 30),
)  # fmt: skip
# Google makes thumbnails of these; Pillow can open them when the original is downloaded.
DOWNLOADABLE = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp", "image/tiff"}

_FOLDER_ID = re.compile(r"^[A-Za-z0-9_-]{10,200}$")


class DriveError(Exception):
    """A problem the studio can fix (wrong link, folder not shared); the message says how."""


@dataclass
class DriveFile:
    id: str
    path: str  # relative to the shared folder, e.g. "Ceremony/IMG_0001.jpg"
    mime_type: str
    thumbnail_link: str
    size: int | None


def folder_id_from_link(link: str) -> str:
    """The folder ID from any usual Drive folder link, or the bare ID itself."""
    link = (link or "").strip()
    if _FOLDER_ID.match(link):
        return link
    parsed = urllib.parse.urlparse(link)
    if parsed.scheme not in ("http", "https") or not parsed.netloc.endswith("google.com"):
        raise DriveError(
            "Paste a Google Drive folder link (it starts with https://drive.google.com)."
        )
    match = re.search(r"/folders/([A-Za-z0-9_-]+)", parsed.path)
    folder_id = match.group(1) if match else urllib.parse.parse_qs(parsed.query).get("id", [""])[0]
    if not _FOLDER_ID.match(folder_id):
        raise DriveError("This link does not point to a Google Drive folder.")
    return folder_id


def _get_json(url: str, params: dict) -> dict:
    query = urllib.parse.urlencode(
        {**params, "key": settings.GOOGLE_API_KEY, "supportsAllDrives": "true"}
    )
    request = urllib.request.Request(f"{url}?{query}", headers={"User-Agent": "PickSnap"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        if error.code == 404:
            raise DriveError(
                "Could not open this folder. In Google Drive, choose Share, then set General "
                "access to “Anyone with the link”, and paste the link again."
            ) from error
        if error.code in (400, 403):
            raise DriveError(
                "Google refused the request. The folder may not be shared with anyone who has "
                "the link, or the import is not set up correctly on the server."
            ) from error
        raise


def list_folder(folder_id: str) -> tuple[str, list[DriveFile]]:
    """The folder's name and every image in it and its subfolders, sorted by path."""
    root = _get_json(f"{API}/{folder_id}", {"fields": "id,name,mimeType"})
    if root.get("mimeType") != FOLDER:
        raise DriveError(
            "This link is a file, not a folder. Share the folder that holds the photos."
        )
    files: list[DriveFile] = []
    pending = [(folder_id, "")]
    seen = {folder_id}
    while pending:
        current, prefix = pending.pop(0)
        token = None
        while True:
            params = {
                "q": f"'{current}' in parents and trashed = false",
                "fields": "nextPageToken,files(id,name,mimeType,thumbnailLink,size,"
                "shortcutDetails(targetId,targetMimeType))",
                "pageSize": 1000,
                "includeItemsFromAllDrives": "true",
                "orderBy": "name_natural",
            }
            if token:
                params["pageToken"] = token
            page = _get_json(API, params)
            for item in page.get("files", []):
                name = _clean(item.get("name", ""))
                if not name:
                    continue
                mime = item.get("mimeType", "")
                if (
                    mime == SHORTCUT
                    and item.get("shortcutDetails", {}).get("targetMimeType") == FOLDER
                ):
                    mime, item = FOLDER, {**item, "id": item["shortcutDetails"]["targetId"]}
                if mime == FOLDER:
                    if item["id"] not in seen:
                        seen.add(item["id"])
                        pending.append((item["id"], f"{prefix}{name}/"))
                elif mime.startswith("image/"):
                    files.append(
                        DriveFile(
                            id=item["id"],
                            path=f"{prefix}{name}",
                            mime_type=mime,
                            thumbnail_link=item.get("thumbnailLink", ""),
                            size=int(item["size"]) if item.get("size") else None,
                        )
                    )
                    if len(files) > MAX_FILES:
                        raise DriveError(f"This folder has more than {MAX_FILES} photos.")
            token = page.get("nextPageToken")
            if not token:
                break
    files.sort(key=lambda f: f.path.lower())
    return _clean(root.get("name", "")), files


def _clean(name: str) -> str:
    """Drive allows any character in names; keep paths safe for the selection exports."""
    name = "".join(ch for ch in name if ch.isprintable())
    return re.sub(r'[|*?"<>/\\]', "_", name).strip()


def _fetch(url: str, limit: int = MAX_DOWNLOAD_BYTES) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "PickSnap"})
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise DriveError("The file is too large to import.")
    return data


def source_image(file: DriveFile) -> bytes:
    """A copy of the photo big enough for the HQ image: Google's own smaller copy when it
    has one, otherwise the original (only for kinds of image Pillow can open)."""
    sized = f"=s{HQ_LONG_EDGE}"
    candidates = []
    if file.thumbnail_link:
        candidates.append(re.sub(r"=s\d+(-[a-z0-9-]+)?$", sized, file.thumbnail_link))
    candidates.append(
        f"https://drive.google.com/thumbnail?id={urllib.parse.quote(file.id)}&sz=w{HQ_LONG_EDGE}"
    )
    for url in candidates:
        try:
            data = _fetch(url, limit=10 * 1024 * 1024)
        except (urllib.error.URLError, TimeoutError, DriveError):
            continue
        if data[:3] == b"\xff\xd8\xff" or data[:8] == b"\x89PNG\r\n\x1a\n" or data[8:12] == b"WEBP":
            return data
    if file.mime_type in DOWNLOADABLE and (file.size or 0) <= MAX_DOWNLOAD_BYTES:
        query = urllib.parse.urlencode({"alt": "media", "key": settings.GOOGLE_API_KEY})
        return _fetch(f"{API}/{urllib.parse.quote(file.id)}?{query}")
    raise DriveError("Google has no preview of this file (often the case for RAW files).")


def _font(size: int):
    try:
        return ImageFont.load_default(size=size)
    except (OSError, TypeError):  # Pillow built without FreeType
        return ImageFont.load_default()


def _draw(image: Image.Image, long_edge: int, watermark: str) -> Image.Image:
    scaled = image.copy()
    scaled.thumbnail((long_edge, long_edge), Image.Resampling.LANCZOS)
    if watermark:
        scaled = _watermark(scaled, watermark)
    return scaled


def _watermark(image: Image.Image, text: str) -> Image.Image:
    """Large and see-through, across the middle along the diagonal (as the browser draws it),
    so it cannot be cropped away but the photo can still be judged."""
    width, height = image.size
    diagonal = math.hypot(width, height)
    at_100 = max(1.0, _font(100).getlength(text))
    size = round(max(16, min(diagonal * 0.7 * 100 / at_100, min(width, height) * 0.2)))
    font = _font(size)
    stroke = max(1, round(size / 14))
    left, top, right, bottom = font.getbbox(text, stroke_width=stroke)
    band = Image.new("RGBA", (right - left + 4, bottom - top + 4), (0, 0, 0, 0))
    ImageDraw.Draw(band).text(
        (2 - left, 2 - top),
        text,
        font=font,
        fill=(255, 255, 255, 150),
        stroke_width=stroke,
        stroke_fill=(0, 0, 0, 100),
    )
    band = band.rotate(
        math.degrees(math.atan2(height, width)), expand=True, resample=Image.Resampling.BICUBIC
    )
    layer = Image.new("RGBA", image.size, (0, 0, 0, 0))
    layer.paste(band, ((width - band.width) // 2, (height - band.height) // 2), band)
    return Image.alpha_composite(image.convert("RGBA"), layer).convert("RGB")


def make_image(data: bytes, watermark: str = "") -> tuple[bytes, int, int]:
    """The small image, a WebP under MAX_IMAGE_BYTES: the largest and best that fits."""
    return _fit(data, watermark, settings.MAX_IMAGE_BYTES, ATTEMPTS)


def make_hq_image(data: bytes, watermark: str = "") -> bytes:
    """The HQ copy, a WebP under MAX_HQ_BYTES."""
    return _fit(data, watermark, settings.MAX_HQ_BYTES, HQ_ATTEMPTS)[0]


def _fit(data: bytes, watermark: str, limit: int, attempts) -> tuple[bytes, int, int]:
    with Image.open(io.BytesIO(data)) as opened:
        image = ImageOps.exif_transpose(opened).convert("RGB")
    drawn: dict[int, Image.Image] = {}
    for edge, quality in attempts:
        if edge not in drawn:
            drawn[edge] = _draw(image, edge, watermark)
        out = io.BytesIO()
        drawn[edge].save(out, "WEBP", quality=quality, method=4)
        if out.tell() <= limit:
            return out.getvalue(), drawn[edge].width, drawn[edge].height
    raise DriveError(f"Could not make this photo smaller than {limit // 1024} KB.")
