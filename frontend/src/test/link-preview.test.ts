import { describe, expect, it } from 'vitest';
import html from '../../index.html?raw';

// The server swaps these exact strings for the gallery link preview on /gallery links
// (GALLERY_PREVIEW in backend/apps/core/views.py). If you change one here, change it there.
const SWAPPED = [
  'PickSnap: photo selection and studio products for photo studios',
  'Let couples choose their album photos online, and buy, sell or rent studio equipment. PickSnap is one place for Indian photo studios.',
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
