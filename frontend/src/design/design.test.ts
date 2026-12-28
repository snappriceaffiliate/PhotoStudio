import { describe, expect, it } from 'vitest';
import { applyLook, LOOKS, measureLight, NEUTRAL, NO_AUTO, skinness, toneCurve } from './look';
import { autoPlace, matchFrames, relayout, slotAspect } from './place';
import { slotRect, visiblePart, withDpi } from './render';
import { TEMPLATES } from './templates';
import type { AlbumPhoto } from './types';

const photo = (id: number, portrait = false): AlbumPhoto => ({
  id: `f${id}`, filename: `${id}.jpg`, relative_path: `${id}.jpg`, width: portrait ? 800 : 1200, height: portrait ? 1200 : 800,
  has_hq: false, thumb_url: '', preview_url: '',
});
const mixed = Array.from({ length: 41 }, (_, i) => photo(i, i % 3 === 0));

describe('templates', () => {
  it.each(TEMPLATES.map((t) => [t.name, t] as const))('%s keeps frames on the sheet, apart, and off the fold', (_, t) => {
    for (const { slots } of t.data.layouts) {
      slots.forEach((s, i) => {
        expect(s.x).toBeGreaterThanOrEqual(0);
        expect(s.x + s.w).toBeLessThanOrEqual(1.0001);
        expect(s.y + s.h).toBeLessThanOrEqual(1.0001);
        if (slots.length > 1) expect(s.x + s.w <= 0.5001 || s.x >= 0.4999).toBe(true);
        for (const o of slots.slice(i + 1)) {
          const apart = s.x + s.w <= o.x + 1e-4 || o.x + o.w <= s.x + 1e-4 || s.y + s.h <= o.y + 1e-4 || o.y + o.h <= s.y + 1e-4;
          expect(apart).toBe(true);
        }
      });
    }
  });
});

describe('automatic placement', () => {
  it.each(TEMPLATES.map((t) => [t.name, t] as const))('%s uses every photo once, in order from page to page', (_, t) => {
    const pages = autoPlace(mixed, t.data, NEUTRAL);
    expect(pages.flatMap((p) => p.photos.map((x) => x.id)).sort()).toEqual(mixed.map((p) => p.id).sort());
    let last = -1;
    for (const p of pages) {
      const numbers = p.photos.map((x) => Number(x.id.slice(1)));
      expect(Math.min(...numbers)).toBe(last + 1);
      last = Math.max(...numbers);
      expect(p.photos.length).toBeLessThanOrEqual(p.slots.length);
    }
    expect(new Set(pages.map((p) => p.id)).size).toBe(pages.length);
  });

  it('gives portrait photos portrait frames', () => {
    const pages = autoPlace(mixed, TEMPLATES[0].data, NEUTRAL);
    const wrong = pages.flatMap((p) => p.photos.map((x, i) => (Number(x.id.slice(1)) % 3 === 0) !== (slotAspect(p.slots[i]) < 1))).filter(Boolean);
    expect(wrong.length).toBeLessThanOrEqual(4);
  });

  it('follows the wanted number of photos a page', () => {
    const count = (n: number) => autoPlace(mixed, TEMPLATES[0].data, NEUTRAL, n).length;
    expect(count(2)).toBeGreaterThan(count(5));
  });

  it('copes with one photo and with none', () => {
    for (const t of TEMPLATES) expect(autoPlace([photo(1)], t.data, NEUTRAL)).toHaveLength(1);
    expect(autoPlace([], TEMPLATES[0].data, NEUTRAL)).toEqual([]);
  });

  it('keeps settings when the page layout changes', () => {
    const [page] = autoPlace([photo(1), photo(2, true)], TEMPLATES[0].data, { ...NEUTRAL, warmth: 9 });
    const next = relayout(page, { slots: [{ x: 0, y: 0, w: 0.2, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }] }, new Map([1, 2].map((i) => [`f${i}`, photo(i, i === 2)])));
    expect(next.photos.map((p) => p.id)).toEqual(['f2', 'f1']);
    expect(next.photos[0].look.warmth).toBe(9);
    expect(matchFrames([1.5, 1.5], next.slots)).toEqual([0, 1]);
  });
});

describe('cropping', () => {
  it('fills the frame without going outside the photo', () => {
    for (const cx of [0, 0.5, 1]) for (const zoom of [1, 2.5]) {
      const v = visiblePart({ cx, cy: 0.9, zoom }, 1200, 800, { w: 300, h: 600 });
      expect(v.x).toBeGreaterThanOrEqual(0);
      expect(v.x + v.w).toBeLessThanOrEqual(1200.001);
      expect(v.y + v.h).toBeLessThanOrEqual(800.001);
      expect(v.w / v.h).toBeCloseTo(0.5);
    }
  });

  it('takes the gap between frames but not off the edge of the sheet', () => {
    const style = { ...TEMPLATES[1].data.style, gap: 0.1 };
    expect(slotRect({ x: 0, y: 0, w: 0.5, h: 1 }, style, 3000)).toEqual({ x: 0, y: 0, w: 1450, h: 1000 });
    expect(slotRect({ x: 0.5, y: 0, w: 0.5, h: 1 }, style, 3000)).toEqual({ x: 1550, y: 0, w: 1450, h: 1000 });
  });
});

const image = (colours: number[][]) => ({ width: colours.length, height: 1, data: new Uint8ClampedArray(colours.flatMap((c) => [...c, 255])) }) as unknown as ImageData;

describe('looks', () => {
  it('leaves a photo alone when nothing is set', () => {
    const p = image([[0, 0, 0], [120, 80, 60], [255, 255, 255]]);
    const before = [...p.data];
    applyLook(p, NEUTRAL, NO_AUTO);
    expect([...p.data]).toEqual(before);
  });

  it('never reverses light and dark, even at the ends of the sliders', () => {
    for (const v of [-100, 100]) for (const key of ['exposure', 'contrast', 'highlights', 'shadows', 'warmth'] as const) {
      const curve = toneCurve({ ...NEUTRAL, [key]: v }, NO_AUTO, 'red');
      for (let i = 1; i < 256; i++) expect(curve[i]).toBeGreaterThanOrEqual(curve[i - 1] - 0.01);
    }
    for (const { data } of LOOKS) {
      const curve = toneCurve(data, { lift: 0.55, black: 0.08, white: 0.86, red: 1.06, blue: 0.94 }, 'green');
      for (let i = 1; i < 256; i++) expect(curve[i]).toBeGreaterThanOrEqual(curve[i - 1] - 0.01);
    }
  });

  it('brightens a dark photo, but only so far', () => {
    const dark = measureLight(image(Array(100).fill([30, 28, 26])).data);
    expect(dark.lift).toBeGreaterThan(0.2);
    expect(dark.lift).toBeLessThanOrEqual(0.55);
    expect(measureLight(image(Array(100).fill([115, 115, 115])).data).lift).toBeCloseTo(0, 1);
  });

  it('makes grey with colour at -100', () => {
    const p = image([[200, 40, 60]]);
    applyLook(p, { ...NEUTRAL, saturation: -100 }, NO_AUTO);
    expect(p.data[0]).toBe(p.data[1]);
    expect(p.data[1]).toBe(p.data[2]);
  });

  it('recognises fair, brown and dark skin, and not cloth, leaves or sky', () => {
    for (const skin of [[233, 194, 166], [198, 134, 66 + 30], [141, 85, 56], [88, 56, 40]]) expect(skinness(skin[0], skin[1], skin[2])).toBeGreaterThan(0.5);
    for (const other of [[190, 10, 30], [60, 120, 50], [110, 160, 220], [240, 240, 240]]) expect(skinness(other[0], other[1], other[2])).toBeLessThan(0.1);
  });

  it('smooths skin but keeps strong edges', () => {
    const p = image([[198, 134, 100], [198, 134, 100]]);
    applyLook(p, { ...NEUTRAL, skin: 100 }, NO_AUTO, image([[208, 144, 110], [98, 34, 20]]));
    expect(p.data[0]).toBeGreaterThan(204);
    expect(p.data[4]).toBe(198);
  });
});

it('marks a print file as 300 dots per inch', async () => {
  const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 9, 9])], { type: 'image/jpeg' });
  const bytes = new Uint8Array(await (await withDpi(jpeg, 300)).arrayBuffer());
  expect([...bytes.slice(13, 18)]).toEqual([1, 1, 44, 1, 44]);
  expect(bytes).toHaveLength(22);
});
