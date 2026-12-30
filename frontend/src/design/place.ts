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

/** Photo 1 goes in frame 1, and so on. Only a photo that would lose almost half of itself, such as a
 * tall one in a wide frame, trades places with another on the page when that helps both. */
function fillInOrder(photos: AlbumPhoto[], slots: Slot[], look: Look | ((p: AlbumPhoto) => Look)): PlacedPhoto[] {
  const order = photos.map((_, i) => i), frames = slots.map(slotAspect);
  const loss = (photo: number, frame: number) => cropLoss(photoAspect(photos[photo]), frames[frame]);
  order.forEach((_, i) => {
    if (loss(order[i], i) < 0.45) return;
    let best = -1, gain = 0.3;
    order.forEach((_, j) => {
      const saved = loss(order[i], i) + loss(order[j], j) - loss(order[j], i) - loss(order[i], j) - Math.abs(i - j) * 0.001;
      if (j !== i && saved > gain) { gain = saved; best = j; }
    });
    if (best >= 0) [order[i], order[best]] = [order[best], order[i]];
  });
  return order.map((i) => placePhoto(photos[i], typeof look === 'function' ? look(photos[i]) : look));
}

/** The designed pages in the studio's order, from the first again when there are more photos. */
function designedPages(photos: AlbumPhoto[], { layouts, style }: TemplateData, look: Look | ((p: AlbumPhoto) => Look)): AlbumPage[] {
  const pages: AlbumPage[] = [];
  for (let start = 0; start < photos.length;) {
    const left = photos.length - start;
    let layout = layouts[pages.length % layouts.length];
    // Repeated pages: the last one is the page that fits what is left.
    if (pages.length >= layouts.length && layout.slots.length > left) {
      layout = layouts.filter((l) => l.slots.length >= left).reduce((a, b) => (b.slots.length < a.slots.length ? b : a));
    }
    const { slots, art, layers } = layout;
    pages.push({ id: newPageId(), slots, art, layers, photos: fillInOrder(photos.slice(start, start + slots.length), slots, look), style });
    start += slots.length;
  }
  return pages;
}

/** The whole album. A long one gets more photos on each page to stay within the page limit; any
 * that still do not fit are left for the studio to place. */
export function autoPlace(photos: AlbumPhoto[], template: TemplateData, look: Look | ((p: AlbumPhoto) => Look), perPage = 3): AlbumPage[] {
  // A PSD template is a set of designed pages, not a choice of layouts.
  if (template.layouts.some((l) => l.art?.length)) return designedPages(photos, template, look).slice(0, MAX_PAGES);
  let pages = layOut(photos, template, look, perPage);
  const most = Math.max(0, ...template.layouts.map((l) => l.slots.length));
  for (let more = perPage + 1; pages.length > MAX_PAGES && more <= most + 2; more++) pages = layOut(photos, template, look, more);
  return pages.slice(0, MAX_PAGES);
}

/** Puts a page's own photos into another layout, keeping each photo's light settings. */
export function relayout(page: AlbumPage, { slots, art, layers }: Layout, photos: Map<string, AlbumPhoto>): AlbumPage {
  const placed = page.photos.slice(0, slots.length);
  const aspects = placed.map((p) => photoAspect(photos.get(p.id) ?? { width: null, height: null }));
  // With fewer photos than frames, only the first frames are filled.
  const match = matchFrames(aspects, slots.slice(0, placed.length));
  return { ...page, slots, art, layers, photos: match.map((i) => ({ ...placed[i] })) };
}
