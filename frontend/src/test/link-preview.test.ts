import { describe, expect, it } from 'vitest';
import html from '../../index.html?raw';

// The server swaps these exact strings for the gallery link preview on /gallery links
// (GALLERY_PREVIEW in backend/apps/core/views.py). If you change one here, change it there.
const SWAPPED = [
  'PickSnap: client photo selection for wedding studios',
  // This one is swapped only on a studio's public page (link_preview in backend/apps/showcase/views.py).
  'Share every wedding as a private gallery your couple opens on WhatsApp. They and their family pick their favourite photos; you get the final list, ready to edit.',
  'Share every wedding as a private gallery your couple opens on WhatsApp. They pick their favourites; you get the final list.',
  '/static/og-image.png',
  'content="image/png"',
  'PickSnap: Every wedding, shared. Every favourite, picked.',
];

describe('link preview tags', () => {
  it('contain every string the server swaps for gallery links', () => {
    for (const text of SWAPPED) expect(html).toContain(text);
  });

  it('point at an absolute image URL, which WhatsApp needs', () => {
    expect(html).toContain('<meta property="og:image" content="https://picksnap.in/static/og-image.png" />');
  });
});
