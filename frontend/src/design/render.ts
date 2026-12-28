/** Draws album pages. Used for the screen, the client's pages, the photo editor and printing. */
import { applyLook, isNeutral, measureLight, NO_AUTO, type AutoLight } from './look';
import { ASPECT, type AlbumPage, type Art, type Layout, type PlacedPhoto, type Slot, type Style } from './types';

export type Picture = ImageBitmap | HTMLCanvasElement | HTMLImageElement;
/** Finds the picture of a photo, or of PSD art (`artId`); undefined while it is loading. */
export type PictureOf = (photoId: string) => Picture | undefined;

export const artId = (name: string) => `art:${name}`;
/** The PSD pictures a page needs, frame shapes included. */
export const artOf = ({ slots, art }: Layout): string[] => [...(art ?? []).map((a) => a.name), ...slots.flatMap((s) => (s.mask ? [s.mask] : []))];

/** Frames and PSD art from back to front. Frames without an order (added by hand) come last. */
export function backToFront({ slots, art }: Layout): ({ art: Art } | { slot: Slot; i: number })[] {
  return [...(art ?? []).map((a) => ({ z: a.z, art: a })), ...slots.map((slot, i) => ({ z: slot.z ?? 2000, slot, i }))].sort((a, b) => a.z - b.z);
}

export interface Rect { x: number; y: number; w: number; h: number }

export function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

export function contextOf(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser cannot draw the album. Use Chrome or Edge on a computer.');
  context.imageSmoothingQuality = 'high';
  return context;
}

/** A frame in pixels. The gap is shared by neighbouring frames, but not taken off the sheet's edge. */
export function slotRect(slot: Slot, style: Style, width: number): Rect {
  const height = width / ASPECT;
  const half = (style.gap * height) / 2;
  const left = slot.x <= 0.001 ? 0 : half, top = slot.y <= 0.001 ? 0 : half;
  const right = slot.x + slot.w >= 0.999 ? 0 : half, bottom = slot.y + slot.h >= 0.999 ? 0 : half;
  const x = Math.round(slot.x * width + left), y = Math.round(slot.y * height + top);
  return {
    x, y,
    w: Math.max(1, Math.round((slot.x + slot.w) * width - right) - x),
    h: Math.max(1, Math.round((slot.y + slot.h) * height - bottom) - y),
  };
}

/** The part of the photo that shows, in the photo's own pixels. */
export function visiblePart(photo: Pick<PlacedPhoto, 'cx' | 'cy' | 'zoom'>, pictureWidth: number, pictureHeight: number, frame: { w: number; h: number }): Rect {
  const scale = Math.max(frame.w / pictureWidth, frame.h / pictureHeight) * photo.zoom;
  const w = frame.w / scale, h = frame.h / scale;
  const within = (centre: number, size: number, full: number) => Math.min(full - size, Math.max(0, centre * full - size / 2));
  return { x: within(photo.cx, w, pictureWidth), y: within(photo.cy, h, pictureHeight), w, h };
}

const measured = new Map<string, AutoLight>();
function autoLight(id: string, picture: Picture): AutoLight {
  const known = measured.get(id);
  if (known) return known;
  const small = makeCanvas(96, Math.max(1, (96 * picture.height) / picture.width));
  const context = contextOf(small);
  context.drawImage(picture, 0, 0, small.width, small.height);
  const light = measureLight(context.getImageData(0, 0, small.width, small.height).data);
  measured.set(id, light);
  return light;
}

/** A soft copy: drawn small and enlarged again, which every browser does quickly. */
function softCopy(source: HTMLCanvasElement, strength: number): ImageData {
  const factor = Math.max(1.5, strength);
  const small = makeCanvas(source.width / factor, source.height / factor);
  contextOf(small).drawImage(source, 0, 0, small.width, small.height);
  const back = makeCanvas(source.width, source.height);
  const context = contextOf(back);
  context.drawImage(small, 0, 0, back.width, back.height);
  return context.getImageData(0, 0, back.width, back.height);
}

/** One part of a photo with its look applied. `edge` is the visible area, for darkened edges. */
export function drawPhoto(picture: Picture, photo: PlacedPhoto, part: Rect, width: number, height: number, frameHeight = height, edge?: Rect): HTMLCanvasElement {
  const canvas = makeCanvas(width, height);
  const context = contextOf(canvas);
  context.drawImage(picture, part.x, part.y, part.w, part.h, 0, 0, canvas.width, canvas.height);
  if (isNeutral(photo.look)) return canvas;
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const soft = photo.look.skin > 0 ? softCopy(canvas, frameHeight * 0.008) : undefined;
  applyLook(pixels, photo.look, photo.look.auto > 0 ? autoLight(photo.id, picture) : NO_AUTO, soft,
    edge && { x: edge.x, y: edge.y, width: edge.w, height: edge.h });
  context.putImageData(pixels, 0, 0);
  return canvas;
}

/** Keeps only what lies inside the frame's shape. */
export function cutShape(canvas: HTMLCanvasElement, shape: Picture, at: Rect = { x: 0, y: 0, w: canvas.width, h: canvas.height }) {
  const context = contextOf(canvas);
  context.globalCompositeOperation = 'destination-in';
  context.drawImage(shape, at.x, at.y, at.w, at.h);
  context.globalCompositeOperation = 'source-over';
}

function framePath(context: CanvasRenderingContext2D, r: Rect, radius: number) {
  context.beginPath();
  if (radius > 0) context.roundRect(r.x, r.y, r.w, r.h, Math.min(radius, r.w / 2, r.h / 2));
  else context.rect(r.x, r.y, r.w, r.h);
}

/** Draws the page `width` pixels wide. Returns false if a photo was still missing. */
export function drawPage(canvas: HTMLCanvasElement, page: AlbumPage, width: number, pictureOf: PictureOf): boolean {
  const height = Math.round(width / ASPECT);
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  const context = contextOf(canvas);
  const { style } = page;
  context.fillStyle = style.background;
  context.fillRect(0, 0, width, height);
  let complete = true;
  for (const item of backToFront(page)) {
    if ('art' in item) {
      const { art } = item, picture = pictureOf(artId(art.name));
      if (picture) context.drawImage(picture, art.x * width, art.y * height, art.w * width, art.h * height);
      else complete = false;
      continue;
    }
    const { slot, i } = item;
    const r = slotRect(slot, style, width);
    const shape = slot.mask ? pictureOf(artId(slot.mask)) : undefined;
    if (slot.mask && !shape) { complete = false; continue; }
    const photo = page.photos[i];
    const picture = photo && pictureOf(photo.id);
    context.save();
    framePath(context, r, style.radius * height);
    if (picture) {
      context.clip();
      const drawn = drawPhoto(picture, photo, visiblePart(photo, picture.width, picture.height, r), r.w, r.h);
      if (shape) cutShape(drawn, shape);
      context.drawImage(drawn, r.x, r.y);
    } else {
      if (photo) complete = false;
      // An empty frame is only marked on screen; it stays blank on a finished page.
      context.fillStyle = 'rgba(128, 118, 110, 0.22)';
      if (photo) context.fill();
    }
    context.restore();
    if (style.border > 0 && photo && !shape) {
      context.strokeStyle = style.border_color;
      context.lineWidth = Math.max(1, style.border * height);
      framePath(context, r, style.radius * height);
      context.stroke();
    }
  }
  return complete;
}

export function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b && b.type === type ? resolve(b) : reject(new Error('This browser could not make the picture. Use Chrome or Edge.'))), type, quality));
}

/** Writes the print resolution into a JPEG, so a lab opens it at the right size in inches. */
export async function withDpi(jpeg: Blob, dpi: number): Promise<Blob> {
  const head = new Uint8Array(await jpeg.slice(0, 20).arrayBuffer());
  const isJfif = head[2] === 0xff && head[3] === 0xe0 && String.fromCharCode(...head.slice(6, 10)) === 'JFIF';
  if (!isJfif) return jpeg;
  head[13] = 1; // dots per inch
  head[14] = head[16] = dpi >> 8;
  head[15] = head[17] = dpi & 255;
  return new Blob([head, jpeg.slice(20)], { type: 'image/jpeg' });
}
