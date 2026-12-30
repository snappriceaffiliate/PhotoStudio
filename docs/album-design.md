# Album Design (prototype)

Turns the photos a client selected into a printed wedding album.

1. **Start**: from an event's selection ("Design album"), or from a folder on the computer (Albums >
   From a folder). A folder album gets its own `Event` with `album_only=True`, so uploads, storage and
   clean-up are shared with events; the Events page and API never show it, it counts towards the plan's
   event limit, and deleting the album deletes it.
2. **Template**: `frontend/src/design/templates.ts` holds the built-in ones. `place.ts` splits the photos
   into pages, in order, choosing the layouts that crop least. Studios can move frames, change the style
   and save the result as their own template.
3. **Light**: `look.ts`. Presets, sliders and automatic light, for a photo, a page or the album. The same
   code draws the screen, the client's pages and the print files. Studios can save their own presets.
4. **Photo editor**: PhotoCraft (MIT/Apache-2.0) in a frame on our own site. `photocraft.ts` hands it the
   page as a layered PSD through its file picker, and catches its save. Its start screen, which asks for a
   file, stays covered until the page is open. The finished picture goes to
   storage; the layers stay in that browser (IndexedDB).
5. **Client**: `/album/<secret link>`, a page-turning preview with "Approve" and "Ask for changes".
6. **Print**: 12 x 36 inch JPGs at 300 DPI, made in the browser from the studio's originals, which are
   never uploaded.

## Set-up

`./scripts/get-photocraft.sh` downloads the pinned PhotoCraft release (35 MB, checksum checked) into
`frontend/public/photocraft/`, which is not in git. The production image does this by itself. To move to a
newer version, change both the version and the checksum, then test opening and saving a page: PhotoCraft
has no official interface for being embedded, so an update can change how that works.

R2's CORS rule must allow `PUT` and `GET` from the site, as uploads already need.

## Known limits

- One album size (12 x 36 inch, open). No bleed or safe-area guides, and no album cover.
- No face detection: crops favour the upper part of a photo and must be checked by eye.
- Automatic retouching is light, colour and gentle skin smoothing. Blemishes are done in the photo editor.
- Pages open in the photo editor at 200 DPI with originals connected, 150 DPI without.
- An edited page reopens with its layers only in the browser that saved it.
- Originals must be connected again after the page is reloaded.
- The studio is not emailed when a client answers; the Albums list shows it.
- Not in any plan or price yet: every studio with an active plan can use it.
- Chrome or Edge on a computer for the studio. Clients can use any phone.

## Album templates from PSD files

Templates > **Add PSD template**. The studio picks its PSD/PSB files (one per open page, 12 × 36 inch,
RGB or CMYK, 8 bit). They are read in the browser by `frontend/src/design/psd/`; the PSD itself is
never uploaded.

- `rules.ts` finds the placeholders: shapes with a photo clipped to them, smart objects, and layers or
  groups with names such as "Photo 1". A flat PSD has none, so the studio marks the areas by hand.
- `PsdTemplate.tsx` shows them for a check. Texts can be kept or removed; they become part of the picture.
- `psd.worker.ts` makes the pictures: the page without its placeholders (`art`, `z = 0`), decorations
  that lie over photos (`z > 0`), and a `mask` for frames that are no rectangle. The page is
  Photoshop's own flattened picture, so its effects are exact; only what is behind a placeholder or a
  removed text is redrawn, without layer effects.
- The pictures are stored as `studios/<id>/album-art/<name>-{full,screen}.webp`. They are deleted once
  no template and no album of the studio uses them.
- `layers.ts` is the PSD's own layers, for the photo editor: one file per page (`<name>-layers.bin`) with
  groups, texts, shapes, masks, effects and hidden layers, at most 7200 pixels wide. When a page is opened,
  each photo is clipped to the designer's area. Smart objects come as plain pictures, and sample photos
  and removed texts are left out. Texts look right as they are; typing in one needs its font, which the
  editor may replace. Templates added before 30 December 2026 have no layers: add their PSDs again.
- The PSDs are the album's pages, in the order of the list (file name order at first; drag to change).
  Photo areas are numbered through all of them, and `place.ts` fills them by number. Only a photo that
  would lose almost half of itself trades places with another on its page. With more photos than areas,
  the pages repeat from the first.

Limits: a photo stays upright in a tilted placeholder, and adjustment layers do not change the placed photos.
