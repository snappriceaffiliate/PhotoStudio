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

## Social media kit

`social/<platform>/`, built by `uv run --python 3.12 --with pillow brand/source/build_social.py`.
Bios and ready-to-post captions are in `social/CAPTIONS.md`.

| Platform | Profile picture | Cover | Posts |
| --- | --- | --- | --- |
| Instagram | `logo/profile-dark-1080.png` | — (highlight covers in `highlights/`) | feed 1080×1350, story 1080×1920 |
| Facebook | `logo/profile-dark-720.png` | `cover-1640x624.jpg` | feed 1080×1080, story 1080×1920 |
| LinkedIn | `logo/profile-dark-400.png` | `company-cover-1128x191.jpg`, `personal-banner-1584x396.jpg` | 1200×627, 1200×1200 |
| X | `logo/profile-dark-400.png` | `header-1500x500.jpg` | 1600×900 |

Each platform folder has a `logo/` folder:

- `profile-dark-*.png`, `profile-light-*.png`, `profile-brown-*.png`: the profile picture in three colours, at that platform's size. Dark is the main one. The platforms crop them to a circle, and the mark is sized to survive it.
- `logo-for-dark-backgrounds-1600x480.png`, `logo-for-light-backgrounds-1600x480.png`, `logo-white-1600x480.png`: the full logo (mark and name) on a see-through background, for putting on posts, reels, thumbnails and collabs.

Four posts in each size: 01 launch, 02 how it works, 03 family, 04 speed. Photos are the free
stock photos from the home page (credits in `frontend/src/assets/home/CREDITS.md`).

### Launch posts (Instagram, Facebook, LinkedIn)

- `social/instagram/launch-carousel/`: six 1080×1350 slides (cover, problem, how it works, family, final list, start trial) and a matching 1080×1920 story.
- `social/facebook/launch-carousel/`: the same six slides at 1080×1080 (Facebook carousels are square) and the story.
- `social/linkedin/launch/`: the six slides as a PDF document carousel, plus single images at 1200×1200 and 1200×627.

All are built by `uv run --python 3.12 --with pillow brand/source/build_launch.py`. The stills in `source/launch/` are frames from the South Indian wedding reel (generated with HeyGen for PickSnap). The caption is in `social/CAPTIONS.md`.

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
