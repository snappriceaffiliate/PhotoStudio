/**
 * The PSD's own layers, kept with a template page so the photo editor can show them. They travel in
 * one file: the layer tree as JSON, then the layers' pictures (WebP), so no PSD has to be uploaded.
 */
import type { Layer, LayerEffectsInfo } from 'ag-psd';
import type { Box } from './rules';

/** Where a picture lies in the file: start and length. */
type At = [number, number];
type Kept = Pick<Layer, 'name' | 'hidden' | 'opacity' | 'fillOpacity' | 'blendMode' | 'clipping' | 'opened' | 'effects' | 'text' | 'adjustment' | 'vectorFill' | 'vectorStroke' | 'vectorMask'>;
export interface LayerNode {
  keep: Kept;
  /** The picture's box in pixels of the packed page. */
  box?: Box; picture?: At;
  mask?: { box: Box; picture: At; color: number };
  /** This layer is a photo area: the frame it became, in fractions of the page. */
  place?: Box & { z: number };
  children?: LayerNode[];
}
export interface LayerTree {
  width: number; height: number; children: LayerNode[];
  /** The lowest layer does not fill the page, so it needs a sheet of paper below. */
  paper: boolean;
  /** Size of all layer pictures, in pixels. */
  pixels: number;
}

export async function pack(tree: LayerTree, pictures: Blob[]): Promise<Blob> {
  const json = new TextEncoder().encode(JSON.stringify(tree));
  return new Blob([new Uint32Array([json.length]), json, ...pictures], { type: 'application/octet-stream' });
}
export async function unpack(file: Blob): Promise<{ tree: LayerTree; pictureAt: (at: At) => Blob }> {
  const size = new DataView(await file.slice(0, 4).arrayBuffer()).getUint32(0, true);
  const tree = JSON.parse(await file.slice(4, 4 + size).text()) as LayerTree;
  return { tree, pictureAt: ([start, length]) => file.slice(4 + size + start, 4 + size + start + length, 'image/webp') };
}

/** Lengths in pixels inside effects and strokes; everything else (angles, colours) stays. */
function scaleLengths<T>(value: T, by: number): T {
  if (Array.isArray(value)) return value.map((v) => scaleLengths(v, by)) as T;
  if (!value || typeof value !== 'object') return value;
  if ('units' in value && 'value' in value) return (value.units === 'Pixels' ? { ...value, value: (value.value as number) * by } : value);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scaleLengths(v, by)])) as T;
}

/** What a layer is besides its pictures, for a page drawn `by` times as large. */
export function scaleKept(l: Kept, by: number): Kept {
  return {
    name: l.name, hidden: l.hidden, opacity: l.opacity, fillOpacity: l.fillOpacity, blendMode: l.blendMode, clipping: l.clipping, opened: l.opened,
    ...(l.effects ? { effects: scaleLengths(l.effects, by) } : {}),
    ...(l.adjustment ? { adjustment: l.adjustment } : {}),
    ...(l.text ? { text: { ...l.text, ...(l.text.transform ? { transform: l.text.transform.map((n) => n * by) } : {}) } } : {}),
    ...(l.vectorFill ? { vectorFill: l.vectorFill } : {}),
    ...(l.vectorStroke ? { vectorStroke: scaleLengths(l.vectorStroke, by) } : {}),
    ...(l.vectorMask ? { vectorMask: { ...l.vectorMask, paths: l.vectorMask.paths.map((p) => ({ ...p, knots: p.knots.map((k) => ({ ...k, points: k.points.map((n) => n * by) })) })) } } : {}),
  };
}

/** An area's own colour, gradient or pattern would cover the photo in it; its shadow and lines stay. */
export function areaEffects(effects: LayerEffectsInfo | undefined): LayerEffectsInfo | undefined {
  if (!effects) return undefined;
  const { solidFill: _c, gradientOverlay: _g, patternOverlay: _p, satin: _s, ...rest } = effects;
  return rest;
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;
/** Which of the page's frames each photo area became: the same place, or else (moved in the album) the same order. */
export function matchAreas(areas: (Box & { z: number })[], slots: (Box & { z?: number })[]): { slot: number; moved: boolean }[] {
  const free = new Set(slots.keys());
  const take = (test: (s: Box & { z?: number }) => boolean) => {
    for (const i of free) if (test(slots[i])) { free.delete(i); return i; }
    return -1;
  };
  const exact = areas.map((a) => take((s) => near(a.x, s.x) && near(a.y, s.y) && near(a.w, s.w) && near(a.h, s.h)));
  return areas.map((a, i) => (exact[i] >= 0 ? { slot: exact[i], moved: false } : { slot: take((s) => s.z === a.z), moved: true }));
}

/** The editor warns and waits from about 1 GB. Its estimate, measured with real album pages. */
export const fitsEditor = (page: number, layers: number) => page * 29 + layers * 4.5 < 950e6;
