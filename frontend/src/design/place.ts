/** Automatic placement: keeps the photos in order and picks the layout that crops them least. */
import { ASPECT, type AlbumPage, type AlbumPhoto, type Look, type PlacedPhoto, type Slot, type TemplateData } from './types';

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
export function autoPlace(photos: AlbumPhoto[], template: TemplateData, look: Look | ((p: AlbumPhoto) => Look), perPage = 3): AlbumPage[] {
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

/** Puts a page's own photos into another layout, keeping each photo's light settings. */
export function relayout(page: AlbumPage, slots: Slot[], photos: Map<string, AlbumPhoto>): AlbumPage {
  const placed = page.photos.slice(0, slots.length);
  const aspects = placed.map((p) => photoAspect(photos.get(p.id) ?? { width: null, height: null }));
  // With fewer photos than frames, only the first frames are filled.
  const match = matchFrames(aspects, slots.slice(0, placed.length));
  return { ...page, slots, photos: match.map((i) => ({ ...placed[i] })) };
}
