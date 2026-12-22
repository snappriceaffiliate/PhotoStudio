# PickSnap logo

The logo is the **Focus** mark: four camera-viewfinder corners around a warm taupe dot, the
moment a photo is in focus and picked. Beside it is the name **pick*snap*** in DM Sans, with
"snap" in italic. On the website the mark animates: the corners slide in and snap onto the dot
when a page opens and on hover. It stays still for people who turn motion off.

## Colours

| Name | Hex | Used for |
| --- | --- | --- |
| Ink | `#0e0a08` | Text, buttons, dark sections, the mark's corners |
| Brown | `#6b4f3c` | Italic accent words, "snap" on light backgrounds |
| Taupe | `#a3806a` | The dot, badges, icon tiles |
| Light brown | `#c9a88f` | "snap" and accent words on dark backgrounds |
| Paper | `#f7f4f0` | Page background |
| White | `#ffffff` | Cards, the mark on dark backgrounds |

## Which file to use

| Need | File |
| --- | --- |
| Website header, documents (light background) | `png/picksnap-logo-520.png` / `-1040.png` |
| Dark background | `png/picksnap-logo-on-dark-520.png` / `-1040.png` |
| One colour (print, stamps, watermark) | `png/picksnap-logo-black-*.png` / `png/picksnap-logo-white-*.png` |
| Mark alone | `svg/picksnap-icon.svg` (also `-black`, `-white`, `-on-dark`), `png/picksnap-icon-512.png` |
| App icon (white mark on an ink tile) | `svg/picksnap-app-icon.svg`, `png/picksnap-app-icon-<size>.png` (16 to 1024) |
| Browser tab | `web/favicon.ico`, `web/favicon.svg` |
| iPhone home screen | `web/apple-touch-icon.png` (180) |
| Android / installable web app | `web/icon-192.png`, `web/icon-512.png`, `web/icon-maskable-512.png` |
| WhatsApp / Instagram / Facebook profile | `social/whatsapp-profile-640.png` (square, the app crops it to a circle) |
| Link preview when a link is shared | `social/og-image-1200x630.png` |
| Cover / banner | `social/cover-1500x500.png` |
| App stores | `social/app-icon-1024.png` |

## Rules

- Keep clear space around the logo of at least half the mark's height on every side.
- Smallest size: the full logo 90 px wide on screen (22 mm in print); below that use the mark alone.
- Don't stretch, recolour or add shadows. Over photos, use the white logo on a dark area.

## Font

DM Sans (SIL Open Font License, free for any use, `font/DM-Sans-OFL.txt`). Headings use
weight 500 with tight letter spacing; accent words use the italic at weight 400 in brown.

## Rebuilding the files

`source/build_focus.py` draws every file above with headless Chrome and copies the web icons
and link-preview image into `frontend/public`:

    uv run --with pillow brand/source/build_focus.py
