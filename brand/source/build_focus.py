"""Build the PickSnap brand files: the Focus mark (viewfinder brackets snapping onto a dot).

Run from the repo root:  uv run --with pillow brand/source/build_focus.py
Writes brand/svg, brand/png, brand/web and brand/social, and copies the web icons and the
link-preview image into frontend/public. PNGs are drawn by headless Chrome, with DM Sans
from brand/font for the name.
"""

import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
B = ROOT / "brand"
FONT = B / "font"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
INK, BROWN, TAUPE, PAPER, WHITE = "#0e0a08", "#6b4f3c", "#a3806a", "#f7f4f0", "#ffffff"
SNAP_ON_DARK = "#c9a88f"
CORNERS = [
    "M10 28V16a6 6 0 0 1 6-6h12",
    "M52 10h12a6 6 0 0 1 6 6v12",
    "M70 52v12a6 6 0 0 1-6 6H52",
    "M28 70H16a6 6 0 0 1-6-6V52",
]


def mark(stroke: str, dot: str = TAUPE) -> str:
    paths = "".join(f'<path d="{d}"/>' for d in CORNERS)
    return (
        f'<g fill="none" stroke="{stroke}" stroke-width="6" stroke-linecap="round" '
        f'stroke-linejoin="round">{paths}</g><circle cx="40" cy="40" r="11" fill="{dot}"/>'
    )


def icon_svg(stroke: str, dot: str = TAUPE) -> str:
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="6 6 68 68">{mark(stroke, dot)}</svg>\n'


def app_icon_svg(pad: float = 0.0) -> str:
    """The mark in white on a near-black tile. `pad` shrinks the mark (maskable safe zone)."""
    s = 1 - pad
    t = 40 * pad
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80">'
        f'<rect width="80" height="80" rx="{0 if pad else 18}" fill="{INK}"/>'
        f'<g transform="translate({t} {t}) scale({s})">{mark(WHITE)}</g></svg>\n'
    )


tmp = Path(tempfile.mkdtemp())
FACE = (
    "@font-face{font-family:'DM Sans';src:url('file://%s') format('woff2');font-style:normal;"
    "font-weight:100 1000}"
    "@font-face{font-family:'DM Sans';src:url('file://%s') format('woff2');font-style:italic;"
    "font-weight:100 1000}"
) % (FONT / "dm-sans-latin-opsz-normal.woff2", FONT / "dm-sans-latin-opsz-italic.woff2")


def shot(body: str, w: int, h: int, out: Path, bg: str = "transparent"):
    out.parent.mkdir(parents=True, exist_ok=True)
    page = tmp / f"{out.stem}.html"
    page.write_text(
        "<!doctype html><html><head><meta charset='utf-8'><style>" + FACE +
        f"html,body{{margin:0;width:{w}px;height:{h}px;overflow:hidden;background:{bg}}}"
        "body{font-family:'DM Sans'}svg{display:block}</style></head><body>" + body + "</body></html>"
    )
    subprocess.run(
        [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
         "--default-background-color=00000000", f"--window-size={w},{h}", f"--screenshot={out}",
         "--allow-file-access-from-files", "--virtual-time-budget=2000", f"file://{page}"],
        check=True, capture_output=True,
    )
    with Image.open(out) as im:
        if im.size != (w, h):
            im.crop((0, 0, w, h)).save(out)


def svg_at(svg: str, size: int) -> str:
    return svg.replace("<svg ", f'<svg width="{size}" height="{size}" ', 1)


def logo(h: int, word: str, snap: str, mark_stroke: str) -> str:
    """Mark and name on one line, `h` px tall."""
    m = svg_at(icon_svg(mark_stroke), h)
    return (
        f"<div style='display:flex;align-items:center;gap:{round(h * 0.32)}px;height:{h}px'>{m}"
        f"<span style='font-size:{round(h * 0.86)}px;font-weight:500;letter-spacing:-0.03em;"
        f"line-height:1;color:{word}'>pick<em style='font-weight:400;color:{snap}'>snap</em></span></div>"
    )


# SVG icons.
svg = B / "svg"
for old in svg.glob("*.svg"):
    old.unlink()
(svg / "picksnap-icon.svg").write_text(icon_svg(INK))
(svg / "picksnap-icon-black.svg").write_text(icon_svg(INK, INK))
(svg / "picksnap-icon-white.svg").write_text(icon_svg(WHITE, WHITE))
(svg / "picksnap-icon-on-dark.svg").write_text(icon_svg(WHITE))
(svg / "picksnap-app-icon.svg").write_text(app_icon_svg())
(svg / "picksnap-app-icon-maskable.svg").write_text(app_icon_svg(pad=0.32))

png = B / "png"
for old in png.glob("*.png"):
    old.unlink()
for size in (16, 32, 48, 64, 128, 256, 512, 1024):
    shot(svg_at(app_icon_svg(), size), size, size, png / f"picksnap-app-icon-{size}.png")
for name, stroke, dot in [("picksnap-icon", INK, TAUPE), ("picksnap-icon-black", INK, INK),
                          ("picksnap-icon-white", WHITE, WHITE)]:
    shot(svg_at(icon_svg(stroke, dot), 512), 512, 512, png / f"{name}-512.png")
for name, word, snap, stroke in [
    ("picksnap-logo", INK, BROWN, INK),
    ("picksnap-logo-on-dark", WHITE, SNAP_ON_DARK, WHITE),
    ("picksnap-logo-black", INK, INK, INK),
    ("picksnap-logo-white", WHITE, WHITE, WHITE),
]:
    shot(logo(120, word, snap, stroke), 520, 120, png / f"{name}-520.png")
    shot(logo(240, word, snap, stroke), 1040, 240, png / f"{name}-1040.png")

web = B / "web"
(web / "favicon.svg").write_text(app_icon_svg())
shot(svg_at(app_icon_svg(), 180), 180, 180, web / "apple-touch-icon.png")
shot(svg_at(app_icon_svg(), 192), 192, 192, web / "icon-192.png")
shot(svg_at(app_icon_svg(), 512), 512, 512, web / "icon-512.png")
shot(svg_at(app_icon_svg(pad=0.32), 512), 512, 512, web / "icon-maskable-512.png")
icons = [Image.open(png / f"picksnap-app-icon-{s}.png") for s in (16, 32, 48)]
icons[2].save(web / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)], append_images=icons[:2])

social = B / "social"
for old in social.glob("*.png"):
    old.unlink()
shot(svg_at(app_icon_svg(), 640), 640, 640, social / "whatsapp-profile-640.png")
shot(svg_at(app_icon_svg(), 1024), 1024, 1024, social / "app-icon-1024.png")
og = (
    f"<div style='box-sizing:border-box;width:1200px;height:630px;padding:84px 90px;background:{INK};"
    "display:flex;flex-direction:column;justify-content:space-between'>"
    + logo(64, WHITE, SNAP_ON_DARK, WHITE)
    + f"<div style='color:{WHITE};font-size:76px;font-weight:400;letter-spacing:-0.035em;line-height:1.04'>"
    "Every wedding, shared.<br><em style='color:" + SNAP_ON_DARK + "'>Every favourite, picked.</em></div>"
    f"<div style='color:#d8cdc3;font-size:28px'>Client photo selection for Indian wedding studios</div></div>"
)
shot(og, 1200, 630, social / "og-image-1200x630.png")
# Gallery links go to couples and family, so they get their own preview: a wedding photo
# and an invitation, with no studio or event names (the login page never confirms that a
# username exists, so the preview cannot depend on it either).
photo = ROOT / "frontend" / "src" / "assets" / "home" / "couple-lights-1400.webp"
og_gallery = (
    f"<div style='width:1200px;height:630px;display:grid;grid-template-columns:520px 1fr;background:{INK}'>"
    f"<div style='background:url({photo.as_uri()}) center 30%/cover'></div>"
    "<div style='box-sizing:border-box;padding:72px 72px 66px;display:flex;flex-direction:column;"
    "justify-content:space-between'>"
    + logo(52, WHITE, SNAP_ON_DARK, WHITE)
    + f"<div><div style='color:{SNAP_ON_DARK};font-size:20px;font-weight:600;letter-spacing:0.16em;"
    "text-transform:uppercase;margin-bottom:22px'>Private gallery</div>"
    f"<div style='color:{WHITE};font-size:58px;font-weight:400;letter-spacing:-0.035em;line-height:1.08'>"
    "Your photos are ready.<br><em style='color:" + SNAP_ON_DARK + "'>Pick your favourites.</em></div></div>"
    "<div style='color:#d8cdc3;font-size:24px;line-height:1.4'>Sign in with the username and password "
    "from your studio.</div></div></div>"
)
shot(og_gallery, 1200, 630, social / "og-gallery-1200x630.png")
cover = (
    f"<div style='width:1500px;height:500px;background:{INK};display:grid;place-items:center'>"
    + logo(110, WHITE, SNAP_ON_DARK, WHITE) + "</div>"
)
shot(cover, 1500, 500, social / "cover-1500x500.png")

public = ROOT / "frontend" / "public"
for f in ("favicon.svg", "favicon.ico", "apple-touch-icon.png", "icon-192.png", "icon-512.png",
          "icon-maskable-512.png"):
    shutil.copy(web / f, public / f)
shutil.copy(social / "og-image-1200x630.png", public / "og-image.png")
# WhatsApp skips preview images over about 300 KB, so the photo preview goes out as JPEG.
with Image.open(social / "og-gallery-1200x630.png") as im:
    im.convert("RGB").save(public / "og-gallery.jpg", quality=84, optimize=True, progressive=True)
shutil.rmtree(tmp)
print("brand files written")
