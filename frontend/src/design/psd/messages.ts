/** What the page and the PSD worker send each other. */
import type { Box, Found } from './rules';

export interface Inspection {
  width: number; height: number;
  /** The page as Photoshop last drew it, small. */
  preview: ImageBitmap;
  places: Found[];
  texts: { id: number; text: string; box: Box; keep: boolean }[];
  notes: string[];
}
/** The studio's answer. A place without a layer is an area drawn by hand. */
export interface Choice { places: { id: number | null; box: Box }[]; removeTexts: number[] }

/** Pictures go to the server in two sizes: for print and for the screen. */
export interface Piece { full: Blob; screen: Blob }
export interface Built {
  /** Fractions of the page, in the order the photos go in. `z` is the drawing order. */
  slots: (Box & { z: number; mask?: Piece })[];
  art: (Box & { z: number; piece: Piece })[];
  /** The PSD's own layers for the photo editor (`layers.ts`). */
  layers?: Blob;
}
export type Request = { type: 'inspect'; file: File } | { type: 'build'; file: File; choice: Choice };
export type Reply = { inspection: Inspection } | { built: Built } | { error: string };
