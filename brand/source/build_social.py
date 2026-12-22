"""Build the PickSnap social media kit: profile pictures, covers and launch posts for
Instagram, Facebook, LinkedIn and X, in each platform's sizes.

Run from the repo root:  uv run --with pillow brand/source/build_social.py
Writes brand/social/<platform>/. Uses the same colours, mark and DM Sans as build_focus.py,
and the free stock wedding photos the home page uses (frontend/src/assets/home, see CREDITS.md).
"""

from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
B = ROOT / "brand"
OUT = B / "social"
FONT = B / "font"
PHOTOS = ROOT / "frontend" / "src" / "assets" / "home"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
INK, BROWN, TAUPE, PAPER, WHITE = "#0e0a08", "#6b4f3c", "#a3806a", "#f7f4f0", "#ffffff"
LIGHT, MUTED_DARK, MUTED = "#c9a88f", "#d8cdc3", "#5f5249"
CORNERS = ["M10 28V16a6 6 0 0 1 6-6h12", "M52 10h12a6 6 0 0 1 6 6v12",
           "M70 52v12a6 6 0 0 1-6 6H52", "M28 70H16a6 6 0 0 1-6-6V52"]

tmp = Path(tempfile.mkdtemp())
FACE = (
    "@font-face{font-family:'DM Sans';src:url('file://%s') format('woff2');font-style:normal;font-weight:100 1000}"
    "@font-face{font-family:'DM Sans';src:url('file://%s') format('woff2');font-style:italic;font-weight:100 1000}"
) % (FONT / "dm-sans-latin-opsz-normal.woff2", FONT / "dm-sans-latin-opsz-italic.woff2")


def photo(name: str) -> str:
    big = PHOTOS / f"{name}-2000.webp"
    return (big if big.exists() else PHOTOS / f"{name}-1400.webp").as_uri()


def mark(stroke: str, dot: str = TAUPE, size: float = 80, width: float = 6) -> str:
    paths = "".join(f'<path d="{d}"/>' for d in CORNERS)
    return (f'<svg width="{size}" height="{size}" viewBox="6 6 68 68" style="display:block;overflow:visible">'
            f'<g fill="none" stroke="{stroke}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round">'
            f'{paths}</g><circle cx="40" cy="40" r="11" fill="{dot}"/></svg>')


def logo(h: float, dark: bool = True) -> str:
    word, snap = (WHITE, LIGHT) if dark else (INK, BROWN)
    return (f"<div style='display:flex;align-items:center;gap:{h * 0.32:.0f}px;height:{h:.0f}px'>"
            f"{mark(word, size=h)}<span style='font-size:{h * 0.86:.0f}px;font-weight:500;letter-spacing:-0.03em;"
            f"line-height:1;color:{word}'>pick<em style='font-weight:400;color:{snap}'>snap</em></span></div>")


def shot(body: str, w: int, h: int, out: Path, clear: bool = False):
    """Render body at w x h with headless Chrome. clear=True keeps a see-through background (PNG only)."""
    out.parent.mkdir(parents=True, exist_ok=True)
    page = tmp / f"{out.parent.parent.name}-{out.parent.name}-{out.stem}.html"
    page.write_text(
        "<!doctype html><html><head><meta charset='utf-8'><style>" + FACE +
        f"html,body{{margin:0;width:{w}px;height:{h}px;overflow:hidden;background:{'transparent' if clear else INK}}}"
        "*{box-sizing:border-box}body{font-family:'DM Sans';-webkit-font-smoothing:antialiased}"
        "em{font-style:italic}p{margin:0}</style></head><body>" + body + "</body></html>")
    png = out.with_suffix(".png")
    subprocess.run(
        [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
         f"--window-size={w},{h}", f"--screenshot={png}", "--allow-file-access-from-files",
         "--virtual-time-budget=3000", *(["--default-background-color=00000000"] if clear else []),
         f"file://{page}"], check=True, capture_output=True)
    with Image.open(png) as im:
        im = im.convert("RGBA" if clear else "RGB").crop((0, 0, w, h))
        if out.suffix == ".jpg":
            im.save(out, quality=90, optimize=True, progressive=True)
            png.unlink()
        else:
            im.save(png)
    print(out.relative_to(B))


# ---------- Profile pictures: the white mark on ink, small enough to survive a circle crop ----------

AVATARS = {  # name: (background, corners, dot)
    "dark": (INK, WHITE, TAUPE),
    "light": (PAPER, INK, TAUPE),
    "brown": (BROWN, WHITE, LIGHT),
}


def avatar(size: int, style: str = "dark") -> str:
    bg, stroke, dot = AVATARS[style]
    return (f"<div style='width:{size}px;height:{size}px;background:{bg};display:grid;place-items:center'>"
            f"{mark(stroke, dot=dot, size=size * 0.5, width=6)}</div>")


def wordmark(w: int, h: int, word: str, snap: str, stroke: str, dot: str = TAUPE) -> str:
    """The mark and the name on a see-through canvas, centred with room around it."""
    lh = h * 0.5
    return (f"<div style='width:{w}px;height:{h}px;display:grid;place-items:center'>"
            f"<div style='display:flex;align-items:center;gap:{lh * 0.32:.0f}px;height:{lh:.0f}px'>"
            f"{mark(stroke, dot=dot, size=lh)}<span style='font-size:{lh * 0.86:.0f}px;font-weight:500;"
            f"letter-spacing:-0.03em;line-height:1;color:{word}'>pick<em style='font-weight:400;color:{snap}'>snap</em>"
            f"</span></div></div>")


WORDMARKS = {  # file: (word, snap, corners, dot)
    "logo-for-dark-backgrounds": (WHITE, LIGHT, WHITE, TAUPE),
    "logo-for-light-backgrounds": (INK, BROWN, INK, TAUPE),
    "logo-white": (WHITE, WHITE, WHITE, WHITE),
}


# ---------- Covers ----------

def strip(names: list[str], w: int, h: int) -> str:
    cells = "".join(f"<div style='background:url({photo(n)}) center 30%/cover'></div>" for n in names)
    return (f"<div style='position:absolute;inset:0;display:grid;grid-template-columns:repeat({len(names)},1fr);"
            f"gap:{max(4, w // 300)}px;width:{w}px;height:{h}px'>{cells}</div>")


def cover(w: int, h: int, title_px: float, logo_h: float, align: str = "center", pad_left: int = 0,
          photos: list[str] | None = None) -> str:
    """A photo strip under a dark veil, the logo and the line on top. Platforms crop covers and
    lay the profile picture over a corner, so the words sit in the middle band."""
    photos = photos or ["bride-red", "couple-garland", "haldi", "couple-lights", "couple-dark", "mehendi-hands"]
    justify = {"center": "center", "right": "flex-end"}[align]
    text_align = {"center": "center", "right": "right"}[align]
    return (
        f"<div style='position:relative;width:{w}px;height:{h}px;overflow:hidden'>{strip(photos, w, h)}"
        f"<div style='position:absolute;inset:0;background:linear-gradient(90deg,rgba(14,10,8,.82),rgba(14,10,8,.7) 50%,rgba(14,10,8,.82))'></div>"
        f"<div style='position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;"
        f"align-items:{justify};text-align:{text_align};gap:{logo_h * 0.5:.0f}px;padding:0 {w * 0.07:.0f}px 0 {pad_left}px'>"
        f"{logo(logo_h)}"
        f"<div style='color:{WHITE};font-size:{title_px:.0f}px;font-weight:400;letter-spacing:-0.03em;line-height:1.1'>"
        f"Share every wedding. <em style='color:{LIGHT}'>Let them pick the favourites.</em></div></div></div>")


# ---------- Posts ----------

POSTS = {
    "01-launch": dict(
        photo="couple-lights", pos="center 25%", badge=True,
        eyebrow="For Indian wedding studios",
        title="Share every wedding.<br><em>Let them pick the favourites.</em>",
        body="A private gallery your couple opens on WhatsApp. They heart the photos they love; you get the final list.",
    ),
    "03-family": dict(
        photo="haldi", pos="center 35%", badge=False,
        eyebrow="Made for the way India marries",
        title="Haldi to vidaai,<br><em>in one gallery.</em>",
        body="The couple invites up to 10 relatives to help choose, each with their own login. Only the couple sends the final selection.",
    ),
    "04-speed": dict(
        photo="bride-red", pos="center 20%", badge=True,
        eyebrow="Faster album selection",
        title="3,000 photos.<br><em>Picked in days, not weeks.</em>",
        body="No more numbered screenshots on WhatsApp. Copy the chosen file names straight into your editing software.",
    ),
}

STEPS = [
    ("Upload the wedding", "The whole folder, JPEG or RAW. Previews are made in your browser, so thousands upload in minutes."),
    ("Share it on WhatsApp", "One tap sends the couple their own login. Family can help choose."),
    ("Get the final picks", "See who chose what as it happens, then copy the file names into your editor."),
]

HEART = ("<svg width='{s}' height='{s}' viewBox='0 0 24 24' fill='{c}' style='display:block'>"
         "<path d='M12 21s-7.5-4.6-9.6-9.2C.9 8.3 3 4.5 6.7 4.5c2.1 0 3.6 1.1 4.3 2.4h2c.7-1.3 2.2-2.4 "
         "4.3-2.4 3.7 0 5.8 3.8 4.3 7.3C19.5 16.4 12 21 12 21Z'/></svg>")


def badge(u: float) -> str:
    return (f"<div style='position:absolute;left:{36 * u:.0f}px;bottom:{36 * u:.0f}px;display:flex;align-items:center;"
            f"gap:{10 * u:.0f}px;padding:{12 * u:.0f}px {22 * u:.0f}px;border-radius:999px;background:{WHITE};color:{INK};"
            f"font-size:{24 * u:.0f}px;font-weight:600;box-shadow:0 {8 * u:.0f}px {30 * u:.0f}px rgba(0,0,0,.25)'>"
            f"{HEART.format(s=round(24 * u), c=TAUPE)}Picked</div>")


def cta(u: float) -> str:
    return (f"<div style='display:flex;align-items:center;gap:{18 * u:.0f}px;flex-wrap:wrap'>"
            f"<span style='display:inline-flex;align-items:center;height:{62 * u:.0f}px;padding:0 {30 * u:.0f}px;"
            f"border-radius:999px;background:{WHITE};color:{INK};font-size:{25 * u:.0f}px;font-weight:600'>Start free trial</span>"
            f"<span style='color:{LIGHT};font-size:{26 * u:.0f}px;font-weight:500'>picksnap.in</span></div>")


def text_block(p: dict, u: float, title_px: float) -> str:
    return (
        f"<p style='color:{LIGHT};font-size:{21 * u:.0f}px;font-weight:600;letter-spacing:.16em;text-transform:uppercase;"
        f"margin-bottom:{22 * u:.0f}px'>{p['eyebrow']}</p>"
        f"<div style='color:{WHITE};font-size:{title_px:.0f}px;font-weight:400;letter-spacing:-0.035em;line-height:1.06'>"
        f"{p['title'].replace('<em>', f'<em style=color:{LIGHT}>')}</div>"
        f"<p style='color:{MUTED_DARK};font-size:{27 * u:.0f}px;line-height:1.45;margin:{26 * u:.0f}px 0 {36 * u:.0f}px;"
        f"max-width:{820 * u:.0f}px'>{p['body']}</p>{cta(u)}")


def photo_post(p: dict, w: int, h: int) -> str:
    u = min(w, h) / 1080
    img = f"background:url({photo(p['photo'])}) {p['pos']}/cover"
    pick = badge(u) if p["badge"] else ""
    r = w / h
    if r < 0.7:  # story: full-bleed photo, words low but above the reply bar
        return (
            f"<div style='position:relative;width:{w}px;height:{h}px;{img}'>"
            f"<div style='position:absolute;inset:0;background:linear-gradient(180deg,rgba(14,10,8,.55) 0,rgba(14,10,8,0) 18%,"
            f"rgba(14,10,8,0) 38%,rgba(14,10,8,.92) 66%,{INK} 100%)'></div>"
            f"<div style='position:absolute;top:{150 * u:.0f}px;left:{72 * u:.0f}px'>{logo(54 * u)}</div>"
            f"<div style='position:absolute;left:{72 * u:.0f}px;right:{72 * u:.0f}px;bottom:{300 * u:.0f}px'>"
            f"{text_block(p, u, 92 * u)}</div></div>")
    if r > 1.3:  # landscape: photo left, words right
        return (
            f"<div style='display:grid;grid-template-columns:44% 1fr;width:{w}px;height:{h}px;background:{INK}'>"
            f"<div style='position:relative;{img}'>{pick}</div>"
            f"<div style='display:flex;flex-direction:column;justify-content:space-between;padding:{64 * u:.0f}px {70 * u:.0f}px'>"
            f"{logo(44 * u)}<div>{text_block(p, u * 0.92, 74 * u)}</div></div></div>")
    # square / portrait: photo on top, words below
    photo_h = 0.5 if r >= 0.95 else 0.52
    return (
        f"<div style='display:grid;grid-template-rows:{photo_h * 100:.0f}% 1fr;width:{w}px;height:{h}px;background:{INK}'>"
        f"<div style='position:relative;{img}'>{pick}"
        f"<div style='position:absolute;top:{40 * u:.0f}px;left:{44 * u:.0f}px;padding:{14 * u:.0f}px {20 * u:.0f}px;"
        f"border-radius:{20 * u:.0f}px;background:rgba(14,10,8,.55)'>{logo(36 * u)}</div></div>"
        f"<div style='display:flex;flex-direction:column;justify-content:center;padding:{40 * u:.0f}px {60 * u:.0f}px'>"
        f"{text_block(p, u * (0.88 if r >= 0.95 else 0.95), (64 if r >= 0.95 else 72) * u)}</div></div>")


def steps_post(w: int, h: int) -> str:
    u = min(w, h) / 1080
    r = w / h
    row = r > 1.3
    items = "".join(
        f"<div style='flex:1;padding:{(30 if row else 30) * u:.0f}px {34 * u:.0f}px;border-radius:{28 * u:.0f}px;background:{WHITE};"
        f"border:1px solid #e7dfd6;display:flex;{'flex-direction:column' if row else 'align-items:flex-start'};gap:{22 * u:.0f}px'>"
        f"<span style='flex:none;display:grid;place-items:center;width:{64 * u:.0f}px;height:{64 * u:.0f}px;border-radius:50%;"
        f"background:{INK};color:{WHITE};font-size:{25 * u:.0f}px;font-weight:600'>{i + 1:02d}</span>"
        f"<div><div style='font-size:{(32 if row else 34) * u:.0f}px;font-weight:600;letter-spacing:-0.02em;color:{INK}'>{t}</div>"
        f"<p style='margin-top:{8 * u:.0f}px;font-size:{(22 if row else 24) * u:.0f}px;line-height:1.45;color:{MUTED}'>{d}</p></div></div>"
        for i, (t, d) in enumerate(STEPS))
    story = r < 0.7
    top_pad = 170 if story else 72
    bottom_pad = 300 if story else 72
    return (
        f"<div style='width:{w}px;height:{h}px;background:{PAPER};display:flex;flex-direction:column;"
        f"justify-content:space-between;padding:{top_pad * u:.0f}px {70 * u:.0f}px {bottom_pad * u:.0f}px'>"
        f"<div>{logo(44 * u, dark=False)}"
        f"<p style='margin-top:{(48 if row else 60) * u:.0f}px;color:{BROWN};font-size:{21 * u:.0f}px;font-weight:600;letter-spacing:.16em;"
        f"text-transform:uppercase'>How it works</p>"
        f"<div style='margin-top:{18 * u:.0f}px;color:{INK};font-size:{(66 if row else 76) * u:.0f}px;font-weight:400;"
        f"letter-spacing:-0.035em;line-height:1.06'>From the last pheras<br><em style='color:{BROWN}'>to the final album list.</em></div></div>"
        f"<div style='display:flex;{'' if row else 'flex-direction:column;'}gap:{20 * u:.0f}px'>{items}</div>"
        f"<div style='display:flex;justify-content:space-between;align-items:center'>"
        f"<span style='color:{BROWN};font-size:{26 * u:.0f}px;font-weight:600'>picksnap.in</span>"
        f"<span style='color:{MUTED};font-size:{22 * u:.0f}px'>Free trial · no card needed</span></div></div>")


# ---------- Instagram highlight covers ----------

ICONS = {
    "how-it-works": "<path d='M4 6h16M4 12h10M4 18h7'/>",
    "features": "<path d='M12 21s-7.5-4.6-9.6-9.2C.9 8.3 3 4.5 6.7 4.5c2.1 0 3.6 1.1 4.3 2.4h2c.7-1.3 2.2-2.4 4.3-2.4 3.7 0 5.8 3.8 4.3 7.3C19.5 16.4 12 21 12 21Z'/>",
    "pricing": "<path d='M7 4h10M7 9h10M10 4c3.3 0 5 1.6 5 4s-1.7 4-5 4H7l8 8'/>",
    "studios": "<path d='M4 8h3l2-3h6l2 3h3v11H4Z'/><circle cx='12' cy='13' r='3.5'/>",
    "faq": "<circle cx='12' cy='12' r='9'/><path d='M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01'/>",
}


def highlight(icon: str) -> str:
    return (f"<div style='width:1080px;height:1920px;background:{INK};display:grid;place-items:center'>"
            f"<div style='width:560px;height:560px;border-radius:50%;background:{TAUPE};display:grid;place-items:center'>"
            f"<svg width='260' height='260' viewBox='0 0 24 24' fill='none' stroke='{WHITE}' stroke-width='1.6' "
            f"stroke-linecap='round' stroke-linejoin='round'>{ICONS[icon]}</svg></div></div>")


# ---------- Build ----------

for d in ("instagram", "facebook", "linkedin", "x"):
    if (OUT / d).exists():
        shutil.rmtree(OUT / d)

ig, fb, li, x = OUT / "instagram", OUT / "facebook", OUT / "linkedin", OUT / "x"

# Each platform's logo/ folder: profile pictures in three colours at the size it asks for,
# and the full logo on a see-through background for putting on posts, videos and thumbnails.
PROFILE = {ig: 1080, fb: 720, li: 400, x: 400}
for folder, size in PROFILE.items():
    for style in AVATARS:
        shot(avatar(size, style), size, size, folder / "logo" / f"profile-{style}-{size}.png")
    for name, colours in WORDMARKS.items():
        shot(wordmark(1600, 480, *colours), 1600, 480, folder / "logo" / f"{name}-1600x480.png", clear=True)

# Facebook shows 820x312 on computers and crops the sides on phones: words stay in the middle.
shot(cover(1640, 624, 52, 68), 1640, 624, fb / "cover-1640x624.jpg")
# LinkedIn's company logo covers the bottom-left corner: words go to the right.
shot(cover(1128, 191, 26, 34, align="right", photos=["bride-red", "couple-garland", "haldi", "couple-lights"]),
     1128, 191, li / "company-cover-1128x191.jpg")
shot(cover(1584, 396, 44, 56, align="right", pad_left=420), 1584, 396, li / "personal-banner-1584x396.jpg")
# X lays the profile picture over the bottom-left: words go to the right.
shot(cover(1500, 500, 46, 60, align="right", pad_left=360), 1500, 500, x / "header-1500x500.jpg")

SIZES = {
    ig: [("post", 1080, 1350), ("story", 1080, 1920)],
    fb: [("post", 1080, 1080), ("story", 1080, 1920)],
    li: [("post", 1200, 627), ("post-square", 1200, 1200)],
    x: [("post", 1600, 900)],
}
for folder, sizes in SIZES.items():
    for kind, w, h in sizes:
        for name, p in POSTS.items():
            shot(photo_post(p, w, h), w, h, folder / f"{name}-{kind}-{w}x{h}.jpg")
        shot(steps_post(w, h), w, h, folder / f"02-how-it-works-{kind}-{w}x{h}.jpg")

for icon in ICONS:
    shot(highlight(icon), 1080, 1920, ig / "highlights" / f"highlight-{icon}.png")
