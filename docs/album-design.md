# Album Design (prototype)

Turns the photos a client selected into a printed wedding album.

1. **Start**: from an event's selection ("Design album") or from Albums.
2. **Template**: `frontend/src/design/templates.ts` holds the built-in ones. `place.ts` splits the photos
   into pages, in order, choosing the layouts that crop least. Studios can move frames, change the style
   and save the result as their own template.
3. **Light**: `look.ts`. Presets, sliders and automatic light, for a photo, a page or the album. The same
   code draws the screen, the client's pages and the print files. Studios can save their own presets.
4. **Photo editor**: PhotoCraft (MIT/Apache-2.0) in a frame on our own site. `photocraft.ts` hands it the
   page as a layered PSD through its file picker, and catches its save. The finished picture goes to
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
