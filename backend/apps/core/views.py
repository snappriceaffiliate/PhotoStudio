from django.conf import settings
from django.db import connection
from django.http import FileResponse, Http404, HttpResponse, JsonResponse
from django.views.decorators.csrf import ensure_csrf_cookie


def health(request):
    """Liveness and database check used by the hosting platform and the smoke test."""
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
        database = "ok"
    except Exception:  # noqa: BLE001 - report any database failure as unhealthy
        database = "error"
    status = 200 if database == "ok" else 503
    return JsonResponse(
        {"status": "ok" if status == 200 else "error", "database": database}, status=status
    )


# What WhatsApp and other apps show for a gallery link, which goes to couples and family
# rather than studios. It is the same for every gallery link: naming the studio or event
# would confirm that a username exists, which the gallery login never does.
GALLERY_PREVIEW = {
    "PickSnap: client photo selection for wedding studios": "Your photos are ready to choose",
    (
        "Share every wedding as a private gallery your couple opens on WhatsApp. "
        "They pick their favourites; you get the final list."
    ): (
        "Open your private gallery, tap \u2661 on the photos you love and submit. "
        "Sign in with the username and password from your studio."
    ),
    "/static/og-image.png": "/static/og-gallery.jpg",
    'content="image/png"': 'content="image/jpeg"',
    "PickSnap: Every wedding, shared. Every favourite, picked.": (
        "A private PickSnap gallery: your photos are ready, pick your favourites."
    ),
}


def gallery_preview(html: str) -> str:
    for old, new in GALLERY_PREVIEW.items():
        html = html.replace(old, new)
    return html


@ensure_csrf_cookie
def spa(request):
    """Serve the built React app for every screen path (production image only)."""
    index = settings.FRONTEND_DIST / "index.html"
    if not index.exists():
        raise Http404("The React app is served by Vite in development: open port 5173.")
    if request.path.startswith("/gallery"):
        response = HttpResponse(gallery_preview(index.read_text()), content_type="text/html")
    elif request.path.startswith("/s/"):
        from apps.showcase.views import link_preview

        html, live = link_preview(index.read_text(), request.path)
        # A page that is not live still opens the app, which shows its owner a draft.
        response = HttpResponse(html, content_type="text/html", status=200 if live else 404)
    else:
        response = FileResponse(index.open("rb"), content_type="text/html")
    response["Cache-Control"] = "no-cache"
    return response
