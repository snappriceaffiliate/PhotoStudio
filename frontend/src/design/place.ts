/** Automatic placement: keeps the photos in order and picks the layout that crops them least. */
import { ASPECT, MAX_PAGES, type AlbumPage, type AlbumPhoto, type Layout, type Look, type PlacedPhoto, type Slot, type TemplateData } from './types';

export const slotAspect = (s: Slot) => (s.w * ASPECT) / s.h;
export const photoAspect = (p: Pick<AlbumPhoto, 'width' | 'height'>) => (p.width && p.height ? p.width / p.height : 1.5);

/** Share of the photo lost when it fills the frame. */
export const cropLoss = (photo: number, frame: number) => 1 - Math.min(photo / frame, frame / photo);

/** Which photo goes in which frame: the narrowest photo in the narrowest frame, and so on.
 * Ties keep the photos in order. Returns, for each frame, the index of its photo. */
export function matchFrames(photos: number[], slots: Slot[]): number[] {
  const byAspect = (values: number[]) => values.map((v, i) => ({ v: Math.round(v * 20), i })).sort((a, b) => a.v - b.v || a.i - b.i);
  const frames = byAspect(slots.map(slotAspect));
  const order = byAspect(photos);
  const result: number[] = [];
  order.forEach((photo, n) => { result[frames[n].i] = photo.i; });
  return result;
}

/** People are usually in the upper part of a photo, so cropping takes more from the bottom. */
export function placePhoto(photo: AlbumPhoto, look: Look): PlacedPhoto {
  return { id: photo.id, cx: 0.5, cy: photoAspect(photo) < 1 ? 0.36 : 0.44, zoom: 1, look };
}

let counter = 0;
export const newPageId = () => `p${Date.now().toString(36)}-${(counter++).toString(36)}`;

function fill(photos: AlbumPhoto[], slots: Slot[], look: Look | ((p: AlbumPhoto) => Look)): PlacedPhoto[] {
  return matchFrames(photos.map(photoAspect), slots).map((i) => placePhoto(photos[i], typeof look === 'function' ? look(photos[i]) : look));
}

/**
 * Splits the photos into pages. Works backwards from the last photo: for every starting photo
 * and every layout, the cheapest way to lay out the rest is kept. Costs are the cropping, a
 * distance from the wanted number of photos a page, and repeating the previous layout.
 */
function layOut(photos: AlbumPhoto[], template: TemplateData, look: Look | ((p: AlbumPhoto) => Look), perPage: number): AlbumPage[] {
  const { layouts, style } = template;
  const aspects = photos.map(photoAspect);
  const L = layouts.length;
  const total = photos.length;
  if (!total || !L) return [];
  const frames = layouts.map((l) => l.slots.map(slotAspect));
  const pageCost = (start: number, l: number): number => {
    const n = frames[l].length;
    if (start + n > total) return Infinity;
    const part = aspects.slice(start, start + n);
    const match = matchFrames(part, layouts[l].slots);
    const crop = match.reduce((sum, photo, frame) => {
      const loss = cropLoss(part[photo], frames[l][frame]);
      return sum + loss * loss * 4;
    }, 0);
    return crop + 0.12 * (n - perPage) ** 2;
  };
  // best[start][previous layout] = [cost, layout]
  const best: [number, number][][] = Array.from({ length: total + 1 }, () => []);
  best[total] = Array.from({ length: L + 1 }, () => [0, -1]);
  for (let start = total - 1; start >= 0; start--) {
    const here = layouts.map((_, l) => {
      const cost = pageCost(start, l);
      return cost === Infinity ? Infinity : cost + best[start + frames[l].length][l][0];
    });
    for (let previous = 0; previous <= L; previous++) {
      let winner: [number, number] = [Infinity, -1];
      here.forEach((cost, l) => {
        const c = cost + (l === previous ? 0.35 : 0);
        if (c < winner[0]) winner = [c, l];
      });
      best[start][previous] = winner;
    }
  }
  const pages: AlbumPage[] = [];
  let start = 0;
  let previous = L;
  while (start < total) {
    const layout = best[start][previous][1];
    if (layout < 0) {
      // Fewer photos left than any layout holds: use the smallest one, with an empty frame.
      const slots = layouts.reduce((a, b) => (b.slots.length < a.slots.length ? b : a)).slots;
      const rest = photos.slice(start, start + slots.length);
      if (rest.length === slots.length) { pages.push({ id: newPageId(), slots, photos: fill(rest, slots, look), style }); start += rest.length; continue; }
      const used = slots.slice(0, rest.length);
      pages.push({ id: newPageId(), slots: used, photos: fill(rest, used, look), style });
      break;
    }
    const { slots } = layouts[layout];
    pages.push({ id: newPageId(), slots, photos: fill(photos.slice(start, start + slots.length), slots, look), style });
    start += slots.length;
    previous = layout;
  }
  return pages;
}

/** Uses every designed page before any is used again. The photos stay in order; the next page is
 * the unused one whose frames crop the next photos least, with earlier pages preferred. */
function eachPageOnce(photos: AlbumPhoto[], { layouts, style }: TemplateData, look: Look | ((p: AlbumPhoto) => Look)): AlbumPage[] {
  const aspects = photos.map(photoAspect), used = layouts.map(() => 0);
  const least = Math.min(...layouts.map((l) => l.slots.length));
  const pages: AlbumPage[] = [];
  for (let start = 0; start < photos.length;) {
    const left = photos.length - start;
    const fits = layouts.map((_, i) => i).filter((i) => layouts[i].slots.length <= left);
    // Fewer photos than any page holds: the smallest page keeps empty frames.
    const open = fits.length ? fits : layouts.map((_, i) => i).filter((i) => layouts[i].slots.length === least);
    const fewest = Math.min(...open.map((i) => used[i]));
    let best = -1, lowest = Infinity;
    open.filter((i) => used[i] === fewest).forEach((i, place) => {
      const { slots } = layouts[i];
      const part = aspects.slice(start, start + slots.length), rest = left - slots.length;
      const crop = fits.length ? matchFrames(part, slots).reduce((sum, p, f) => sum + cropLoss(part[p], slotAspect(slots[f])), 0) / slots.length : 0;
      const cost = crop + place * 0.02 + (rest > 0 && rest < least ? 0.5 : 0);
      if (cost < lowest) { lowest = cost; best = i; }
    });
    const { slots, art } = layouts[best];
    const part = photos.slice(start, start + slots.length);
    pages.push({ id: newPageId(), slots, art, photos: fill(part, slots.slice(0, part.length), look), style });
    used[best]++;
    start += slots.length;
  }
  return pages;
}

/** The whole album. A long one gets more photos on each page to stay within the page limit; any
 * that still do not fit are left for the studio to place. */
export function autoPlace(photos: AlbumPhoto[], template: TemplateData, look: Look | ((p: AlbumPhoto) => Look), perPage = 3): AlbumPage[] {
  // A PSD template is a set of designed pages, not a choice of layouts.
  if (template.layouts.some((l) => l.art?.length)) return eachPageOnce(photos, template, look).slice(0, MAX_PAGES);
  let pages = layOut(photos, template, look, perPage);
  const most = Math.max(0, ...template.layouts.map((l) => l.slots.length));
  for (let more = perPage + 1; pages.length > MAX_PAGES && more <= most + 2; more++) pages = layOut(photos, template, look, more);
  return pages.slice(0, MAX_PAGES);
}

/** Puts a page's own photos into another layout, keeping each photo's light settings. */
export function relayout(page: AlbumPage, { slots, art }: Layout, photos: Map<string, AlbumPhoto>): AlbumPage {
  const placed = page.photos.slice(0, slots.length);
  const aspects = placed.map((p) => photoAspect(photos.get(p.id) ?? { width: null, height: null }));
  // With fewer photos than frames, only the first frames are filled.
  const match = matchFrames(aspects, slots.slice(0, placed.length));
  return { ...page, slots, art, photos: match.map((i) => ({ ...placed[i] })) };
}
