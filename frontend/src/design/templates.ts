/** The built-in templates. No frame crosses the fold in the middle, except the single full-width photo. */
import type { Slot, Style, Template } from './types';

type Box = [x: number, y: number, w: number, h: number];

const HALF: Box = [0, 0, 0.5, 1];
/** The right-hand page of each layout; the left one is a list of the same kind. */
const PAGE = {
  full: [[0, 0, 0.5, 1]],
  portrait: [[0.139, 0, 0.222, 1]],
  twoPortraits: [[0, 0, 0.25, 1], [0.25, 0, 0.25, 1]],
  stack: [[0.11, 0, 0.28, 0.5], [0.11, 0.5, 0.28, 0.5]],
  stackAndPortrait: [[0, 0, 0.28, 0.5], [0, 0.5, 0.28, 0.5], [0.28, 0, 0.22, 1]],
  portraitAndStack: [[0, 0, 0.22, 1], [0.22, 0, 0.28, 0.5], [0.22, 0.5, 0.28, 0.5]],
  four: [[0, 0, 0.25, 0.5], [0.25, 0, 0.25, 0.5], [0, 0.5, 0.25, 0.5], [0.25, 0.5, 0.25, 0.5]],
} satisfies Record<string, Box[]>;
type PageKind = keyof typeof PAGE;

const SPREADS: (PageKind[] | Box[])[] = [
  [[0, 0, 1, 1]],
  [HALF.map((v, i) => (i === 0 ? 0.25 : v)) as Box],
  ['full', 'full'],
  ['full', 'portrait'], ['portrait', 'full'], ['portrait', 'portrait'],
  ['full', 'twoPortraits'], ['twoPortraits', 'full'],
  ['full', 'stack'], ['stack', 'full'], ['portrait', 'stack'], ['twoPortraits', 'portrait'],
  ['full', 'stackAndPortrait'], ['portraitAndStack', 'full'], ['twoPortraits', 'twoPortraits'], ['stack', 'stack'],
  ['full', 'four'], ['four', 'full'], ['twoPortraits', 'stackAndPortrait'], ['portraitAndStack', 'twoPortraits'],
  ['twoPortraits', 'four'], ['four', 'twoPortraits'], ['portraitAndStack', 'stackAndPortrait'],
  ['four', 'four'],
];

const round = (n: number) => Math.round(n * 1e5) / 1e5;

/** Every layout with up to `most` photos, set in from the sheet's edges by `margin` (in sheet heights). */
function layouts(margin: number, most: number, least = 1) {
  const side = margin / 3; // the sheet is three times as wide as it is high
  return SPREADS.map((spread) => {
    const boxes = typeof spread[0] === 'string'
      ? (spread as PageKind[]).flatMap((kind, page) => (PAGE[kind] as Box[]).map(([x, y, w, h]): Box => [x + page / 2, y, w, h]))
      : (spread as Box[]);
    const slots: Slot[] = boxes.map(([x, y, w, h]) => {
      if (w === 1 || !margin) return { x: round(x), y, w, h };
      // Each page keeps the same margin on all four sides, so nothing sits close to the fold.
      const page = x >= 0.5 ? 0.5 : 0;
      const across = (0.5 - 2 * side) / 0.5;
      if (x === 0.25 && w === 0.5) return { x: round(x + side), y: margin, w: round(w - 2 * side), h: round(1 - 2 * margin) };
      return {
        x: round(page + side + (x - page) * across), y: round(margin + y * (1 - 2 * margin)),
        w: round(w * across), h: round(h * (1 - 2 * margin)),
      };
    });
    return { slots };
  }).filter((l) => l.slots.length <= most && l.slots.length >= least);
}

/** No blank paper left around the photos. */
const coversSheet = ({ slots }: { slots: Slot[] }) => slots.reduce((area, s) => area + s.w * s.h, 0) > 0.99;

const style = (background: string, gap: number, radius = 0, border = 0, border_color = '#ffffff'): Style =>
  ({ background, gap, radius, border, border_color });

export const TEMPLATES: Template[] = [
  { id: 'classic', name: 'Classic white', note: 'White pages with even margins', data: { style: style('#ffffff', 0.02), layouts: layouts(0.05, 6) } },
  { id: 'edge', name: 'Edge to edge', note: 'Photos fill the whole sheet', data: { style: style('#ffffff', 0.008), layouts: layouts(0, 6).filter(coversSheet) } },
  { id: 'royal', name: 'Royal dark', note: 'Dark pages, thin gold frames', data: { style: style('#1b1310', 0.026, 0, 0.003, '#c9a46a'), layouts: layouts(0.055, 5) } },
  { id: 'ivory', name: 'Soft ivory', note: 'Warm paper, rounded corners', data: { style: style('#f3ece2', 0.026, 0.025), layouts: layouts(0.06, 5) } },
  { id: 'story', name: 'Big moments', note: 'One to three large photos a page', data: { style: style('#ffffff', 0.012), layouts: layouts(0.03, 3) } },
  { id: 'busy', name: 'Many photos', note: 'Up to eight photos a page', data: { style: style('#ffffff', 0.014), layouts: layouts(0.03, 8, 3) } },
];
