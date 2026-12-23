"""Build the launch posts for Instagram, Facebook and LinkedIn.

Run from the repo root:  uv run --python 3.12 --with pillow brand/source/build_launch.py
Writes:
  brand/social/instagram/launch-carousel/  6 slides 1080x1350 and a 1080x1920 story
  brand/social/facebook/launch-carousel/   6 slides 1080x1080 and a 1080x1920 story
  brand/social/linkedin/launch/            a 6-page document carousel (PDF, 1080x1350) and single images
                                           at 1200x1200 and 1200x627 Uses the brand colours, mark and DM Sans, and stills from
the South Indian wedding reel (brand/source/launch/, generated with HeyGen for PickSnap).
"""

from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
B = ROOT / "brand"
SOCIAL = B / "social"
STILLS = B / "source" / "launch"
FONT = B / "font"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
INK, BROWN, TAUPE, PAPER, WHITE = "#0e0a08", "#6b4f3c", "#a3806a", "#f7f4f0", "#ffffff"
LIGHT, MUTED_DARK, MUTED, LINE, GREEN = "#c9a88f", "#d8cdc3", "#5f5249", "#e7dfd6", "#1d6b3a"
CORNERS = ["M10 28V16a6 6 0 0 1 6-6h12", "M52 10h12a6 6 0 0 1 6 6v12",
           "M70 52v12a6 6 0 0 1-6 6H52", "M28 70H16a6 6 0 0 1-6-6V52"]
W, H = 1080, 1350

tmp = Path(tempfile.mkdtemp())
FACE = (
    "@font-face{font-family:'DM Sans';src:url('file://%s') format('woff2');font-style:normal;font-weight:100 1000}"
    "@font-face{font-family:'DM Sans';src:url('file://%s') format('woff2');font-style:italic;font-weight:100 1000}"
) % (FONT / "dm-sans-latin-opsz-normal.woff2", FONT / "dm-sans-latin-opsz-italic.woff2")


def still(name: str) -> str:
    return (STILLS / f"{name}.jpg").as_uri()


def mark(stroke: str, size: float, dot: str = TAUPE) -> str:
    paths = "".join(f'<path d="{d}"/>' for d in CORNERS)
    return (f'<svg width="{size:.0f}" height="{size:.0f}" viewBox="6 6 68 68" style="display:block;flex:none">'
            f'<g fill="none" stroke="{stroke}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">'
            f'{paths}</g><circle cx="40" cy="40" r="11" fill="{dot}"/></svg>')


def logo(h: float, dark: bool = True) -> str:
    word, snap = (WHITE, LIGHT) if dark else (INK, BROWN)
    return (f"<div style='display:flex;align-items:center;gap:{h * 0.32:.0f}px;height:{h:.0f}px'>{mark(word, h)}"
            f"<span style='font-size:{h * 0.86:.0f}px;font-weight:500;letter-spacing:-0.03em;line-height:1;color:{word}'>"
            f"pick<em style='font-weight:400;color:{snap}'>snap</em></span></div>")


HEART = ("<svg width='{s}' height='{s}' viewBox='0 0 24 24' style='display:block;flex:none'><path d='M12 20.5s-7.5-4.6-7.5-10.1"
         "A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.5 2.8c0 5.5-7.5 10.1-7.5 10.1Z' fill='{c}'/></svg>")
CHECK = ("<svg width='{s}' height='{s}' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.6' "
         "stroke-linecap='round' stroke-linejoin='round' style='display:block;flex:none'><path d='M5 12.5l4.5 4.5L19 7.5'/></svg>")


def shot(body: str, out: Path, w: int = W, h: int = H, scale: float = 1.0):
    """Render body (laid out at w x h) to out; scale > 1 renders it sharper at a larger pixel size."""
    out.parent.mkdir(parents=True, exist_ok=True)
    page = tmp / f"{out.stem}.html"
    page.write_text(
        "<!doctype html><html><head><meta charset='utf-8'><style>" + FACE +
        f"html,body{{margin:0;width:{w}px;height:{h}px;overflow:hidden;background:{INK}}}"
        "*{box-sizing:border-box}body{font-family:'DM Sans';-webkit-font-smoothing:antialiased;color:#fff}"
        f"em{{font-style:italic;font-weight:400}}p{{margin:0}}.dark em{{color:{LIGHT}}}.light em{{color:{BROWN}}}"
        ".eyebrow{font-size:24px;font-weight:600;letter-spacing:.16em;text-transform:uppercase}"
        ".title{font-weight:400;letter-spacing:-0.04em;line-height:1.02}"
        "</style></head><body>" + body + "</body></html>")
    png = tmp / f"{out.stem}.png"
    subprocess.run(
        [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--force-device-scale-factor={scale}",
         f"--window-size={w},{h}", f"--screenshot={png}", "--allow-file-access-from-files",
         "--virtual-time-budget=3000", f"file://{page}"], check=True, capture_output=True)
    with Image.open(png) as im:
        im.convert("RGB").crop((0, 0, round(w * scale), round(h * scale))).save(out, quality=92, optimize=True, progressive=True)
    print(out.relative_to(B) if out.is_relative_to(B) else out.name)


def counter(n: int, dark: bool = True) -> str:
    c = "rgba(255,255,255,.7)" if dark else MUTED
    return (f"<div style='position:absolute;top:56px;right:64px;font-size:24px;font-weight:600;color:{c};"
            f"letter-spacing:.06em'>{n}/6</div>")


def swipe(dark: bool = True) -> str:
    c = WHITE if dark else INK
    return (f"<div style='position:absolute;right:64px;bottom:58px;display:flex;align-items:center;gap:12px;"
            f"font-size:26px;font-weight:600;color:{c}'>Swipe<svg width='34' height='34' viewBox='0 0 24 24' fill='none' "
            f"stroke='{c}' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'><path d='M5 12h14M13 6l6 6-6 6'/></svg></div>")


def photo_bg(name: str, pos: str, veil: str) -> str:
    return (f"<div style='position:absolute;inset:0;background:url({still(name)}) {pos}/cover'></div>"
            f"<div style='position:absolute;inset:0;background:{veil}'></div>")


def slide(cls: str, h: int, bg: str = "") -> str:
    return f"<div class='{cls}' style='position:relative;width:1080px;height:{h}px;overflow:hidden;{bg}'>"


def cover(h: int, swipe_cue: bool = True) -> str:
    tall = h > 1200
    return (
        slide("dark", h)
        + photo_bg("cover-camera", "center 38%" if tall else "center 30%",
                   "linear-gradient(180deg,rgba(14,10,8,.55) 0,rgba(14,10,8,0) 20%,rgba(14,10,8,0) "
                   + ("34%,rgba(14,10,8,.7) 52%,rgba(14,10,8,.93) 66%" if tall else "26%,rgba(14,10,8,.72) 44%,rgba(14,10,8,.94) 60%")
                   + ",#0e0a08 100%)")
        + f"<div style='position:absolute;top:52px;left:64px'>{logo(50)}</div>"
        + "<div style='position:absolute;top:56px;right:64px;display:flex;align-items:center;gap:12px;padding:12px 24px;"
          f"border-radius:999px;background:{WHITE};color:{INK};font-size:26px;font-weight:600'>"
          f"<span style='width:14px;height:14px;border-radius:50%;background:{GREEN}'></span>Now live</div>"
        + f"<div style='position:absolute;left:64px;right:64px;bottom:{150 if tall else 130}px'>"
          f"<p class='eyebrow' style='color:{LIGHT};margin-bottom:22px'>For South Indian wedding studios</p>"
          f"<div class='title' style='font-size:{118 if tall else 108}px'>Introducing<br><em>PickSnap.</em></div>"
          f"<p style='margin-top:28px;font-size:{36 if tall else 34}px;line-height:1.35;color:{MUTED_DARK};max-width:860px'>"
          "The easiest way for your couple to pick their wedding photos.</p></div>"
        + (swipe() if swipe_cue else "") + "</div>")


BUBBLES = [
    ("Anna, send photo 245 🙏", "9:42 pm", 0),
    ("No no, the other one!", "9:43 pm", 70),
    ("Amma wants the haldi photos also", "10:15 pm", 20),
    ("Can you send all again? 😅", "11:58 pm", 90),
]


def problem(h: int) -> str:
    tall = h > 1200
    shown = BUBBLES if tall else BUBBLES[:2] + BUBBLES[3:]
    fs = 36 if tall else 33
    bubbles = "".join(
        f"<div style='margin-left:{x}px;align-self:flex-start;max-width:760px;padding:{20 if tall else 18}px 30px 14px;"
        f"border-radius:30px 30px 30px 8px;background:{PAPER};color:{INK};box-shadow:0 18px 40px rgba(0,0,0,.35)'>"
        f"<div style='font-size:{fs}px;font-weight:500;letter-spacing:-0.01em'>{t}</div>"
        f"<div style='margin-top:6px;text-align:right;font-size:22px;color:{MUTED}'>{tm}</div></div>"
        for t, tm, x in shown)
    return (
        slide("dark", h)
        + photo_bg("late-night", "center 30%",
                   "linear-gradient(180deg,rgba(14,10,8,.9) 0,rgba(14,10,8,.55) 45%,rgba(14,10,8,.7) 70%,#0e0a08 100%)")
        + counter(2)
        + f"<p class='eyebrow' style='position:absolute;top:60px;left:64px;color:{LIGHT}'>Sound familiar?</p>"
        + f"<div style='position:absolute;top:{150 if tall else 130}px;left:64px;right:64px;display:flex;flex-direction:column;"
          f"gap:{22 if tall else 18}px'>{bubbles}</div>"
        + f"<div style='position:absolute;left:64px;right:64px;bottom:{110 if tall else 100}px'>"
          f"<div class='title' style='font-size:{88 if tall else 78}px'>3,000 photos.<br>100 messages.<br><em>Every single wedding.</em></div></div>"
        + swipe() + "</div>")


STEPS = [
    ("Upload the wedding", "The whole folder, JPEG or RAW. Thousands of photos upload in minutes."),
    ("Share it on WhatsApp", "One tap sends the couple a private gallery with their own login."),
    ("They pick the favourites", "The couple taps a heart on the photos they love, right from their phone."),
]


def how(h: int) -> str:
    tall = h > 1200
    steps = "".join(
        f"<div style='display:flex;gap:28px;align-items:flex-start;padding:{34 if tall else 24}px 36px;border-radius:30px;"
        f"background:{WHITE};border:1px solid {LINE}'>"
        f"<span style='flex:none;display:grid;place-items:center;width:{72 if tall else 64}px;height:{72 if tall else 64}px;"
        f"border-radius:50%;background:{INK};color:{WHITE};font-size:26px;font-weight:600'>{i + 1:02d}</span>"
        f"<div><div style='font-size:{40 if tall else 36}px;font-weight:600;letter-spacing:-0.02em;color:{INK}'>{t}</div>"
        f"<p style='margin-top:8px;font-size:{29 if tall else 26}px;line-height:1.38;color:{MUTED}'>{d}</p></div></div>"
        for i, (t, d) in enumerate(STEPS))
    return (
        slide("light", h, f"background:{PAPER};color:{INK}")
        + counter(3, dark=False)
        + f"<div style='position:absolute;top:{110 if tall else 80}px;left:64px;right:64px'>"
          f"<p class='eyebrow' style='color:{BROWN};margin-bottom:{22 if tall else 16}px'>How it works</p>"
          + (f"<div class='title' style='font-size:96px'>Upload. Share.<br><em>They pick.</em></div></div>" if tall else
             f"<div class='title' style='font-size:80px'>Upload. Share. <em>They pick.</em></div></div>")
        + f"<div style='position:absolute;left:64px;right:64px;top:{470 if tall else 290}px;display:flex;flex-direction:column;"
          f"gap:{24 if tall else 18}px'>{steps}</div>"
        + swipe(dark=False) + "</div>")


def tag(name: str, left: int, top: int) -> str:
    return (f"<div style='position:absolute;left:{left}px;top:{top}px;display:flex;align-items:center;gap:10px;"
            f"padding:12px 22px 12px 16px;border-radius:999px;background:{WHITE};color:{INK};font-size:28px;font-weight:600;"
            f"box-shadow:0 12px 30px rgba(0,0,0,.3)'>{HEART.format(s=28, c=TAUPE)}{name}</div>")


def family(h: int) -> str:
    tall = h > 1200
    ph = 770 if tall else 690
    tags = (tag("Paati", 120, 520) + tag("Divya", 120, 140) + tag("Karthik", 720, 110)) if tall else \
           (tag("Paati", 90, 560) + tag("Divya", 90, 300) + tag("Karthik", 730, 270))
    return (
        slide("dark", h, "background:#0e0a08")
        + f"<div style='position:absolute;left:0;right:0;top:0;height:{ph}px;background:url({still('paati')}) center {34 if tall else 31}%/cover'></div>"
        + f"<div style='position:absolute;left:0;right:0;top:{ph - 210}px;height:220px;background:linear-gradient(180deg,rgba(14,10,8,0),#0e0a08)'></div>"
        + tags + counter(4)
        + f"<div style='position:absolute;left:64px;right:64px;top:{800 if tall else 680}px'>"
          f"<p class='eyebrow' style='color:{LIGHT};margin-bottom:{22 if tall else 16}px'>Made for Indian families</p>"
          f"<div class='title' style='font-size:{92 if tall else 68}px'>The couple, Amma,{'<br>' if tall else ' '}<em>even Paati.</em></div>"
          f"<p style='margin-top:{26 if tall else 20}px;font-size:{32 if tall else 27}px;line-height:1.4;color:{MUTED_DARK};max-width:{920 if tall else 820}px'>"
          "Invite up to 10 family helpers, each with their own login. Every heart shows who picked it. "
          "Only the couple sends the final selection.</p></div>"
        + swipe() + "</div>")


def final(h: int) -> str:
    tall = h > 1200
    files = ["IMG_0412.CR3", "IMG_0587.CR3", "DSC_1123.NEF"] if tall else ["IMG_0412.CR3", "IMG_0587.CR3"]
    rows = "".join(
        f"<div style='display:flex;align-items:center;gap:18px;padding:{18 if tall else 14}px 0;{'border-top:2px solid #f1e9e2;' if i else ''}"
        f"font-family:ui-monospace,Menlo,monospace;font-size:31px;font-weight:600;color:{INK}'>{HEART.format(s=30, c=TAUPE)}{f}</div>"
        for i, f in enumerate(files))
    return (
        slide("light", h, "background:#efe7df;color:#0e0a08")
        + counter(5, dark=False)
        + f"<div style='position:absolute;top:{110 if tall else 80}px;left:64px;right:64px'>"
          f"<p class='eyebrow' style='color:{BROWN};margin-bottom:{22 if tall else 16}px'>No more back and forth</p>"
          + ("<div class='title' style='font-size:96px'>You get the<br><em>final list.</em></div></div>" if tall else
             "<div class='title' style='font-size:80px'>You get the <em>final list.</em></div></div>")
        + f"<div style='position:absolute;left:64px;right:64px;top:{420 if tall else 290}px;padding:{40 if tall else 32}px 44px;"
          f"border-radius:36px;background:{WHITE};box-shadow:0 40px 90px rgba(14,10,8,.16)'>"
          f"<div style='display:flex;justify-content:space-between;align-items:center;gap:20px'>"
          f"<div style='font-size:38px;font-weight:600;letter-spacing:-0.02em'>Divya &amp; Karthik · Wedding</div>"
          f"<span style='display:flex;align-items:center;gap:10px;padding:10px 22px;border-radius:999px;background:#f1e9e2;color:{BROWN};"
          f"font-size:27px;font-weight:600'>{HEART.format(s=26, c=BROWN)}412 chosen</span></div>"
          f"<div style='margin:{26 if tall else 20}px 0 {30 if tall else 24}px;border:2px solid {LINE};border-radius:24px;padding:6px 30px'>{rows}"
          f"<div style='padding:{16 if tall else 12}px 0;border-top:2px solid #f1e9e2;font-size:28px;color:{MUTED}'>and {412 - len(files)} more</div></div>"
          f"<div style='display:flex;align-items:center;justify-content:center;gap:12px;height:{96 if tall else 88}px;border-radius:999px;"
          f"background:{GREEN};color:{WHITE};font-size:36px;font-weight:600'>{CHECK.format(s=34)}File names copied</div></div>"
        + f"<p style='position:absolute;left:64px;right:200px;bottom:{120 if tall else 56}px;font-size:{31 if tall else 27}px;line-height:1.4;color:#5f5249'>"
          "Paste the names into your editor, or let the copy tool gather the chosen originals, RAW included.</p>"
        + swipe(dark=False) + "</div>")


def cta(h: int, note: str) -> str:
    tall = h > 1200
    return (
        slide("dark", h)
        + photo_bg("filter-coffee", "center 32%" if tall else "center 26%",
                   "linear-gradient(180deg,rgba(14,10,8,.35) 0,rgba(14,10,8,.15) "
                   + ("30%,rgba(14,10,8,.82) 55%,#0e0a08 82%)" if tall else "18%,rgba(14,10,8,.82) 42%,#0e0a08 72%)"))
        + counter(6)
        + f"<div style='position:absolute;left:64px;right:64px;bottom:{120 if tall else 80}px'>"
          f"<div style='margin-bottom:{46 if tall else 34}px'>{logo(70 if tall else 60)}</div>"
          f"<div class='title' style='font-size:{92 if tall else 80}px'>Share every wedding.<br><em>Let them pick the favourites.</em></div>"
          f"<div style='margin-top:{48 if tall else 38}px;display:flex;align-items:center;gap:26px;flex-wrap:wrap'>"
          f"<span style='display:inline-flex;align-items:center;height:100px;padding:0 50px;border-radius:999px;background:{WHITE};"
          f"color:{INK};font-size:38px;font-weight:600'>Start your free trial</span>"
          f"<span style='font-size:30px;color:{MUTED_DARK};line-height:1.35'>No card needed<br>"
          f"<b style='color:{LIGHT};font-weight:600'>picksnap.in</b>{note}</span></div></div></div>")


def story() -> str:
    return (
        slide("dark", 1920)
        + photo_bg("cover-camera", "center 30%",
                   "linear-gradient(180deg,rgba(14,10,8,.7) 0,rgba(14,10,8,0) 18%,rgba(14,10,8,0) 34%,rgba(14,10,8,.72) 50%,rgba(14,10,8,.94) 62%,#0e0a08 100%)")
        + f"<div style='position:absolute;top:150px;left:72px'>{logo(58)}</div>"
        + "<div style='position:absolute;left:72px;right:72px;bottom:330px'>"
          "<div style='display:inline-flex;align-items:center;gap:12px;padding:12px 24px;margin-bottom:34px;border-radius:999px;"
          f"background:{WHITE};color:{INK};font-size:28px;font-weight:600'>"
          f"<span style='width:14px;height:14px;border-radius:50%;background:{GREEN}'></span>Now live</div>"
          "<div class='title' style='font-size:124px'>Introducing<br><em>PickSnap.</em></div>"
          f"<p style='margin-top:30px;font-size:40px;line-height:1.35;color:{MUTED_DARK}'>Share every wedding.<br>"
          "Let your couple pick the favourites.</p>"
          "<div style='margin-top:46px;display:flex;align-items:center;gap:24px'>"
          f"<span style='display:inline-flex;align-items:center;height:104px;padding:0 52px;border-radius:999px;background:{WHITE};"
          f"color:{INK};font-size:40px;font-weight:600'>Start free trial</span>"
          f"<span style='font-size:40px;font-weight:600;color:{LIGHT}'>picksnap.in</span></div></div></div>")


def wide() -> str:
    """LinkedIn link-style image, laid out at 1080x564 and rendered at 1200x627 (1.91:1)."""
    return (
        slide("dark", 564, "background:#0e0a08;display:grid;grid-template-columns:47% 1fr")
        + f"<div style='background:url({still('cover-camera')}) center 36%/cover'></div>"
        + "<div style='display:flex;flex-direction:column;justify-content:space-between;padding:44px 50px 46px'>"
          "<div style='display:flex;justify-content:space-between;align-items:center'>" + logo(38)
        + f"<span style='display:flex;align-items:center;gap:9px;padding:8px 18px;border-radius:999px;background:{WHITE};color:{INK};"
          f"font-size:19px;font-weight:600'><span style='width:10px;height:10px;border-radius:50%;background:{GREEN}'></span>Now live</span></div>"
          "<div>"
          f"<p class='eyebrow' style='font-size:17px;color:{LIGHT};margin-bottom:14px'>For South Indian wedding studios</p>"
          "<div class='title' style='font-size:66px'>Introducing<br><em>PickSnap.</em></div>"
          f"<p style='margin-top:16px;font-size:23px;line-height:1.4;color:{MUTED_DARK}'>Share every wedding. Let your couple pick the "
          "favourites, right from WhatsApp.</p></div>"
          f"<div style='display:flex;align-items:center;gap:18px'><span style='display:inline-flex;align-items:center;height:62px;"
          f"padding:0 30px;border-radius:999px;background:{WHITE};color:{INK};font-size:23px;font-weight:600'>Start your free trial</span>"
          f"<span style='font-size:23px;font-weight:600;color:{LIGHT}'>picksnap.in</span></div></div></div>")


def carousel(folder: Path, h: int, note: str):
    if folder.exists():
        shutil.rmtree(folder)
    slides = [("cover", cover(h)), ("problem", problem(h)), ("how-it-works", how(h)),
              ("family", family(h)), ("final-list", final(h)), ("start-trial", cta(h, note))]
    paths = []
    for i, (name, body) in enumerate(slides, 1):
        out = folder / f"{i:02d}-{name}-1080x{h}.jpg"
        shot(body, out, 1080, h)
        paths.append(out)
    return paths


# Instagram: 4:5 carousel, the link lives in the bio
carousel(SOCIAL / "instagram" / "launch-carousel", 1350, " · link in bio")
shot(story(), SOCIAL / "instagram" / "launch-carousel" / "launch-story-1080x1920.jpg", 1080, 1920)

# Facebook: square carousel (Facebook carousels are 1:1), links in the post work
carousel(SOCIAL / "facebook" / "launch-carousel", 1080, "")
shot(story(), SOCIAL / "facebook" / "launch-carousel" / "launch-story-1080x1920.jpg", 1080, 1920)

# LinkedIn: a document carousel (PDF of 4:5 pages) plus single images for a plain image post
li = SOCIAL / "linkedin" / "launch"
pages = carousel(tmp / "li-pages", 1350, " · link in comments")
if li.exists():
    shutil.rmtree(li)
li.mkdir(parents=True)
ims = [Image.open(p).convert("RGB") for p in pages]
ims[0].save(li / "PickSnap-launch-document-carousel.pdf", save_all=True, append_images=ims[1:], resolution=144)
print((li / "PickSnap-launch-document-carousel.pdf").relative_to(B))
shot(cover(1080, swipe_cue=False), li / "launch-post-1200x1200.jpg", 1080, 1080, scale=1200 / 1080)
shot(wide(), li / "launch-post-1200x627.jpg", 1080, 564, scale=1200 / 1080)
