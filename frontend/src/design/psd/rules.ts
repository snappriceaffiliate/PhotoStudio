/** Finds the photo placeholders in a PSD album page. No drawing here: only what the layers say. */

export interface Box { x: number; y: number; w: number; h: number }
export type Kind = 'smart' | 'pixel' | 'shape' | 'text' | 'other';

/** One visible layer without children, bottom layer first. Boxes are in the PSD's pixels. */
export interface Leaf {
  id: number; name: string; kind: Kind; box: Box;
  /** The layer this one is clipped to (Photoshop: "Create Clipping Mask"). */
  base?: number;
  /** The photo in a group that is named like a placeholder (`photoInGroup`). */
  named?: boolean;
  text?: string;
  /** How much of its box the layer covers, 0 to 1. */
  solid: number;
}

export interface Found { id: number; box: Box; on: boolean }

const PHOTO = /(^|[^a-z])(photos?|images?|img|pics?|pictures?|place ?holders?|insert|drop)([^a-z]|$)/i;
const DECORATION = /(^|[^a-z])(back ?ground|bg|textures?|patterns?|flowers?|floral|leaf|leaves|overlay|borders?|frames?|shadows?|lights?|glow|glitter|gold|logo|ornaments?|decorations?|mandala|paint|brush|splash|smoke|dust)([^a-z]|$)/i;
// "Photo frame 1" is a usual name for a placeholder.
export const looksLikePhoto = (name: string) => PHOTO.test(name) && !DECORATION.test(name.replace(/frames?/gi, ''));
const HINT = /photo|image|picture|here|place|insert|drop|double.?click/i;

export const area = (b: Box) => Math.max(0, b.w) * Math.max(0, b.h);
export function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
const same = (a: Box, b: Box) => overlap(a, b) / (area(a) + area(b) - overlap(a, b) || 1) > 0.85;

/** In a group called "Photo 1", the photo lies on its white card: the uppermost large layer. */
export function photoInGroup(leaves: Leaf[]): Leaf | undefined {
  const largest = Math.max(0, ...leaves.map((l) => area(l.box)));
  return leaves.filter((l) => l.kind !== 'text' && l.kind !== 'other' && area(l.box) > 0.4 * largest).at(-1);
}

/** Every layer that could hold a photo; `on` marks the ones that surely or most likely do. */
export function findPlaceholders(leaves: Leaf[], sheet: { width: number; height: number }): Found[] {
  const whole = sheet.width * sheet.height;
  const share = (l: Leaf) => area(l.box) / whole;
  const pictures = new Set(leaves.filter((l) => l.base !== undefined && (l.kind === 'smart' || l.kind === 'pixel')).map((l) => l.base!));
  const possible = leaves.filter((l) => l.base === undefined && l.kind !== 'text' && l.kind !== 'other' && share(l) > 0.004 && l.solid > 0.35);
  const sure = (l: Leaf) => {
    if (pictures.has(l.id) || l.named || looksLikePhoto(l.name)) return true;
    // A smart object is a photo unless its name says otherwise, it is see-through, or it fills the page behind everything.
    return l.kind === 'smart' && !DECORATION.test(l.name) && l.solid > 0.6 && share(l) > 0.012 && share(l) < 0.92;
  };
  let chosen = possible.filter(sure);
  // Nothing says "photo": photos that were simply pasted in are solid pictures of a fair size.
  if (!chosen.length) chosen = possible.filter((l) => l.kind === 'pixel' && !DECORATION.test(l.name) && l.solid > 0.9 && share(l) > 0.03 && share(l) < 0.92);
  // A frame and its photo often have the same place: the upper one is the photo.
  const on = new Set(chosen.filter((l, i) => !chosen.slice(i + 1).some((other) => same(l.box, other.box))).map((l) => l.id));
  return possible.filter((l) => share(l) < 0.97 || on.has(l.id)).map((l) => ({ id: l.id, box: l.box, on: on.has(l.id) }));
}

/** The order in which people look at a spread: the left page and then the right one, each row by row. */
export function readingOrder<T extends { box: Box }>(places: T[], width: number): T[] {
  const middle = (p: T) => p.box.x + p.box.w / 2;
  return [places.filter((p) => middle(p) < width / 2), places.filter((p) => middle(p) >= width / 2)].flatMap((side) => {
    const rows: T[][] = [];
    for (const p of [...side].sort((a, b) => a.box.y - b.box.y)) {
      const row = rows.at(-1);
      if (row && p.box.y < row[0].box.y + row[0].box.h / 2) row.push(p); else rows.push([p]);
    }
    return rows.flatMap((row) => row.sort((a, b) => a.box.x - b.box.x));
  });
}

/** Text such as "Place photo here", which must not stay on the page. */
export const isHint = (text: Leaf, holes: Box[]) => HINT.test(text.text ?? '') && holes.some((h) => overlap(h, text.box) > 0.6 * area(text.box));

/**
 * The drawing order. Placeholders keep their order (z = 10, 20, ...). A layer stays behind them
 * all (z = 0) unless it lies on top of a placeholder below it; then it is drawn just after the
 * highest such placeholder.
 */
export function drawingOrder(leaves: Leaf[], placeholders: { id: number; box: Box }[]): { slotZ: Map<number, number>; layerZ: Map<number, number> } {
  const place = new Map(leaves.map((l, i) => [l.id, i]));
  const holes = [...placeholders].sort((a, b) => ((place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity)) || 0);
  const slotZ = new Map(holes.map((h, i) => [h.id, (i + 1) * 10]));
  const layerZ = new Map<number, number>();
  leaves.forEach((l, i) => {
    let z = 0;
    for (const h of holes) if ((place.get(h.id) ?? Infinity) < i && overlap(h.box, l.box) > 0) z = slotZ.get(h.id)! + 5;
    layerZ.set(l.id, z);
  });
  return { slotZ, layerZ };
}
