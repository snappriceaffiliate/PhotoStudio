/**
 * Reads a PSD album page: finds its placeholders, and turns the rest into pictures.
 *
 * Outside the placeholders, the page is Photoshop's own finished picture, so effects, blending and
 * fonts are exact. Behind each placeholder (where that picture shows the designer's sample photo)
 * and under removed texts, the layers below are drawn here instead. One layer is decoded at a time:
 * a full-size layer takes about 150 MB.
 */
import { getCompositeImageData, getLayerImageData, getLayerMaskImageData, initializeCanvas, readPsd, type Layer, type LayerMaskData, type PixelData, type Psd } from 'ag-psd';
import type { Built, Choice, Inspection, Piece, Reply, Request } from './messages';
import { areaEffects, pack, scaleKept, type LayerNode } from './layers';
import { drawingOrder, findPlaceholders, isHint, looksLikePhoto, photoInGroup, area, type Box, type Leaf } from './rules';

const ASPECT = 3;
const SCREEN_WIDTH = 2000;
const MAX_WIDTH = 12_000;
const MAX_LAYERS = 1500;
const LAYERS_WIDTH = 7200; // the widest page the photo editor opens (EDIT_WIDTH)

initializeCanvas((w, h) => new OffscreenCanvas(w, h) as unknown as HTMLCanvasElement);

type Canvas = OffscreenCanvas;
const make = (w: number, h: number): Canvas => new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
function ink(canvas: Canvas): OffscreenCanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser ran out of memory. Close other tabs and try again.');
  context.imageSmoothingQuality = 'high';
  return context;
}
const drop = (canvas: Canvas) => { canvas.width = canvas.height = 1; };

function toCanvas(pixels: PixelData): Canvas {
  const canvas = make(pixels.width, pixels.height);
  const bytes = pixels.data as unknown as Uint8ClampedArray<ArrayBuffer>;
  ink(canvas).putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.byteLength), pixels.width, pixels.height), 0, 0);
  return canvas;
}

/* ---- The layers ---- */

interface Node { leaf: Leaf; layer: Layer; parents: Layer[]; opacity: number }

function boxOf(l: Layer): Box {
  return { x: l.left ?? 0, y: l.top ?? 0, w: (l.right ?? 0) - (l.left ?? 0), h: (l.bottom ?? 0) - (l.top ?? 0) };
}
function kindOf(l: Layer): Leaf['kind'] {
  if (l.text) return 'text';
  if (l.placedLayer) return 'smart';
  if (l.adjustment) return 'other';
  if (l.vectorFill || l.vectorStroke) return 'shape';
  return 'pixel';
}

/** Visible layers, bottom first. */
function visible(psd: Psd): Node[] {
  const nodes: Node[] = [];
  let id = 0;
  const walk = (layers: Layer[], parents: Layer[], opacity: number, shown: boolean, group: string) => {
    let base: number | undefined, baseShown = true;
    const start = nodes.length;
    for (const layer of layers) {
      const see = shown && !layer.hidden;
      const alpha = opacity * (layer.opacity ?? 1);
      if (layer.children) {
        walk(layer.children, [...parents, layer], alpha, see, looksLikePhoto(layer.name ?? '') ? layer.name! : '');
        base = undefined; baseShown = see;
        continue;
      }
      const own = id++; // every layer gets a number, so it is the same in both passes
      if (id > MAX_LAYERS) throw new Error('This PSD has too many layers.');
      const clipped = !!layer.clipping && base !== undefined;
      if (!layer.clipping) { base = own; baseShown = see; }
      const box = boxOf(layer);
      if (!see || (layer.clipping && !baseShown) || area(box) <= 0) continue;
      nodes.push({
        leaf: { id: own, name: layer.name ?? '', kind: kindOf(layer), box, solid: 1, ...(clipped ? { base } : {}), ...(layer.text ? { text: layer.text.text } : {}) },
        layer, parents, opacity: alpha,
      });
    }
    if (!group) return;
    const inside = nodes.slice(start).filter((n) => n.leaf.kind !== 'text' && n.leaf.base === undefined);
    if (inside.some((n) => n.leaf.named || looksLikePhoto(n.leaf.name))) return;
    const photo = photoInGroup(inside.map((n) => n.leaf));
    if (photo) photo.named = true;
  };
  walk(psd.children ?? [], [], 1, true, '');
  return nodes;
}

/** Hides what a layer mask hides. `canvas` starts at `box`. */
function applyMask(canvas: Canvas, box: Box, mask: LayerMaskData | undefined, pixels: PixelData | undefined) {
  if (!mask || mask.disabled || !pixels) return;
  const grey = toCanvas(pixels);
  const image = ink(grey).getImageData(0, 0, grey.width, grey.height);
  for (let i = 0; i < image.data.length; i += 4) { image.data[i + 3] = image.data[i]; }
  ink(grey).putImageData(image, 0, 0);
  const whole = make(canvas.width, canvas.height);
  const context = ink(whole);
  const x = (mask.left ?? 0) - box.x, y = (mask.top ?? 0) - box.y;
  if ((mask.defaultColor ?? 0) > 0) {
    context.globalAlpha = mask.defaultColor! / 255;
    context.fillRect(0, 0, whole.width, whole.height);
    context.globalAlpha = 1;
    context.clearRect(x, y, grey.width, grey.height);
  }
  context.drawImage(grey, x, y);
  const target = ink(canvas);
  target.globalCompositeOperation = 'destination-in';
  target.drawImage(whole, 0, 0);
  target.globalCompositeOperation = 'source-over';
  drop(whole); drop(grey);
}

/** The layer's own picture with its masks, starting at the layer's corner. (`leaf.box` may be
 * smaller: it is the part that can be seen.) */
function drawLayer({ layer, parents }: Node): Canvas | null {
  const pixels = getLayerImageData(layer);
  if (!pixels) return null;
  const canvas = toCanvas(pixels);
  const at = boxOf(layer);
  for (const l of [layer, ...parents]) if (l.mask) applyMask(canvas, at, l.mask, getLayerMaskImageData(l));
  return canvas;
}

const BLENDS: Record<string, GlobalCompositeOperation> = {
  multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten', 'color dodge': 'color-dodge', 'color burn': 'color-burn',
  'linear dodge': 'lighter', 'hard light': 'hard-light', 'soft light': 'soft-light', difference: 'difference', exclusion: 'exclusion',
  hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity',
};

/** Draws layers over each other, with clipping, opacity and blending; not Photoshop's effects. */
function paint(target: Canvas, nodes: Node[]) {
  const context = ink(target);
  for (const node of nodes) {
    if (node.leaf.base !== undefined || node.leaf.kind === 'other') continue;
    const canvas = drawLayer(node);
    if (!canvas) continue;
    const at = boxOf(node.layer);
    for (const above of nodes) {
      if (above.leaf.base !== node.leaf.id || above.leaf.kind === 'other') continue;
      const clipped = drawLayer(above);
      if (!clipped) continue;
      const own = ink(canvas);
      own.globalCompositeOperation = 'source-atop';
      own.globalAlpha = above.opacity;
      own.drawImage(clipped, boxOf(above.layer).x - at.x, boxOf(above.layer).y - at.y);
      own.globalAlpha = 1;
      own.globalCompositeOperation = 'source-over';
      drop(clipped);
    }
    context.globalAlpha = node.opacity;
    context.globalCompositeOperation = BLENDS[node.layer.blendMode ?? ''] ?? 'source-over';
    context.drawImage(canvas, at.x, at.y);
    drop(canvas);
  }
  context.globalAlpha = 1;
  context.globalCompositeOperation = 'source-over';
}

/** The covered part of a picture: its share of the box, and the box around it (in its pixels). */
function coverage(canvas: Canvas): { solid: number; box: Box } | null {
  const scale = Math.min(1, 500 / Math.max(canvas.width, canvas.height));
  const small = make(canvas.width * scale, canvas.height * scale);
  ink(small).drawImage(canvas, 0, 0, small.width, small.height);
  const { data } = ink(small).getImageData(0, 0, small.width, small.height);
  let count = 0, x0 = small.width, y0 = small.height, x1 = -1, y1 = -1;
  for (let y = 0; y < small.height; y++) for (let x = 0; x < small.width; x++) {
    const alpha = data[(y * small.width + x) * 4 + 3];
    if (alpha < 24) continue;
    count += alpha / 255;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, sx = canvas.width / small.width, sy = canvas.height / small.height;
  // At full coverage the edges are exact; otherwise they are within one small pixel.
  return { solid: count / (w * h), box: { x: x0 * sx, y: y0 * sy, w: w * sx, h: h * sy } };
}

const onSheet = (b: Box, psd: Psd): Box => {
  const x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y));
  return { x, y, w: Math.min(psd.width, Math.ceil(b.x + b.w)) - x, h: Math.min(psd.height, Math.ceil(b.y + b.h)) - y };
};

/* ---- The file ---- */

function open(bytes: ArrayBuffer): Psd {
  let psd: Psd;
  try {
    psd = readPsd(bytes, { useRawData: true, useRawThumbnail: true, skipThumbnail: true, skipLinkedFilesData: true });
  } catch (err) {
    throw new Error(`This file could not be read as a PSD${err instanceof Error && /mode|bit/i.test(err.message) ? '. Save it as RGB, 8 bit, and add it again' : ''}.`);
  }
  if ((psd.bitsPerChannel ?? 8) !== 8) throw new Error('This PSD has 16 or 32 bits per channel. In Photoshop choose Image > Mode > 8 Bits/Channel, then save.');
  if (psd.width > MAX_WIDTH) throw new Error(`This PSD is ${psd.width.toLocaleString('en-IN')} pixels wide. The most is ${MAX_WIDTH.toLocaleString('en-IN')}.`);
  if (Math.abs(psd.width / psd.height / ASPECT - 1) > 0.02) {
    const { horizontalResolution: dpi, horizontalResolutionUnit: unit } = psd.imageResources?.resolutionInfo ?? {};
    const inch = (n: number) => Math.round((n / (dpi! * (unit === 'PPCM' ? 2.54 : 1))) * 10) / 10;
    throw new Error(`This page is ${dpi ? `${inch(psd.height)} × ${inch(psd.width)} inch` : `${psd.width} × ${psd.height} pixels`}. Only open pages of 12 × 36 inch can be used for now.`);
  }
  return psd;
}
const hasPicture = (psd: Psd) => psd.imageResources?.versionInfo?.hasRealMergedData !== false;

/** Measures only the layers that could hold a photo. */
function measure(nodes: Node[], psd: Psd) {
  for (const node of nodes) {
    const { leaf } = node;
    if (leaf.kind === 'text' || leaf.kind === 'other' || leaf.base !== undefined || area(leaf.box) < psd.width * psd.height * 0.004) continue;
    const canvas = drawLayer(node);
    const seen = canvas && coverage(canvas);
    leaf.solid = seen?.solid ?? 0;
    if (seen) leaf.box = onSheet({ x: leaf.box.x + seen.box.x, y: leaf.box.y + seen.box.y, w: seen.box.w, h: seen.box.h }, psd);
    if (canvas) drop(canvas);
  }
}

function finished(psd: Psd, nodes: Node[]): Canvas {
  const pixels = hasPicture(psd) ? getCompositeImageData(psd) : undefined;
  const canvas = make(psd.width, psd.height);
  const context = ink(canvas);
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (pixels) {
    const whole = toCanvas(pixels);
    context.drawImage(whole, 0, 0);
    drop(whole);
  } else paint(canvas, nodes);
  return canvas;
}

function inspect(psd: Psd): Inspection {
  const nodes = visible(psd);
  const whole = finished(psd, nodes);
  const small = make(1600, (1600 * psd.height) / psd.width);
  ink(small).drawImage(whole, 0, 0, small.width, small.height);
  drop(whole);
  measure(nodes, psd);
  const leaves = nodes.map((n) => n.leaf);
  const places = findPlaceholders(leaves, psd);
  const holes = places.filter((p) => p.on).map((p) => p.box);
  const notes: string[] = [];
  if (psd.colorMode === 4) notes.push('This PSD is in CMYK. Its colours may shift a little; save it as RGB for an exact match.');
  if (!hasPicture(psd)) notes.push('This PSD was saved without “Maximize Compatibility”, so its shadows and effects are missing. Turn it on in Photoshop (Preferences > File Handling) and save again.');
  if (nodes.length <= 1) notes.push('This PSD is one flat picture. Mark the photo areas yourself.');
  return {
    width: psd.width, height: psd.height, preview: small.transferToImageBitmap(), places, notes,
    texts: leaves.filter((l) => l.kind === 'text' && l.text?.trim()).map((l) => ({ id: l.id, text: l.text!.replace(/\s+/g, ' ').trim(), box: l.box, keep: !isHint(l, holes) })),
  };
}

async function piece(canvas: Canvas, sheetWidth: number): Promise<Piece> {
  const full = await canvas.convertToBlob({ type: 'image/webp', quality: 0.92 });
  const scale = Math.min(1, SCREEN_WIDTH / sheetWidth);
  const small = make(canvas.width * scale, canvas.height * scale);
  ink(small).drawImage(canvas, 0, 0, small.width, small.height);
  const screen = await small.convertToBlob({ type: 'image/webp', quality: 0.9 });
  if (full.type !== 'image/webp') throw new Error('This browser cannot make the template pictures. Use Chrome or Edge.');
  return { full, screen };
}

/** A line drawn inside the placeholder's edge by a layer effect: the photo goes inside it. */
function insideLine(layer: Layer | undefined): number {
  if (!layer?.effects || layer.effects.disabled) return 0;
  return Math.max(0, ...(layer.effects.stroke ?? []).filter((s) => s.enabled !== false && s.present !== false)
    .map((s) => (s.size?.value ?? 0) * ({ inside: 1, center: 0.5, outside: 0 }[s.position ?? 'outside'])));
}

/** The PSD's own layers for the photo editor. Sample photos and removed texts stay out. */
async function keepLayers(psd: Psd, nodes: Node[], removed: Set<number>, areas: Map<number, Box & { z: number }>, holes: Set<number>): Promise<Blob> {
  const ids = new Map(nodes.map((n) => [n.layer, n]));
  const by = Math.min(1, LAYERS_WIDTH / psd.width);
  // What lies far outside the page is cut off: it would only take memory.
  const room = psd.height * 0.1;
  const pictures: Blob[] = [];
  let bytes = 0, pixels = 0;
  const store = async (canvas: Canvas, box: Box, cut: Box) => {
    const at = { x: Math.round(cut.x * by), y: Math.round(cut.y * by), w: Math.max(1, Math.round(cut.w * by)), h: Math.max(1, Math.round(cut.h * by)) };
    const small = make(at.w, at.h);
    ink(small).drawImage(canvas, cut.x - box.x, cut.y - box.y, cut.w, cut.h, 0, 0, at.w, at.h);
    drop(canvas);
    const blob = await small.convertToBlob({ type: 'image/webp', quality: 0.94 });
    drop(small);
    pictures.push(blob);
    const picture: [number, number] = [bytes, blob.size];
    bytes += blob.size;
    pixels += at.w * at.h;
    return { box: at, picture };
  };
  const onPage = (b: Box): Box => {
    const x = Math.max(-room, b.x), y = Math.max(-room, b.y);
    return { x, y, w: Math.min(psd.width + room, b.x + b.w) - x, h: Math.min(psd.height + room, b.y + b.h) - y };
  };
  const walk = async (layers: Layer[]): Promise<LayerNode[]> => {
    const out: LayerNode[] = [];
    let base = true; // the layer below, which clipped layers belong to, is there and holds no photo
    for (const layer of layers) {
      if (layer.clipping && !base) continue;
      const node = ids.get(layer), id = node?.leaf.id;
      if (!layer.clipping) base = false;
      if (id !== undefined && removed.has(id)) continue;
      const keep = scaleKept(layer, by);
      if (keep.effects?.patternOverlay) delete keep.effects.patternOverlay; // its pattern is not kept
      const area = id === undefined ? undefined : areas.get(id);
      if (id !== undefined && holes.has(id) && !area) continue; // too small to hold a photo
      if (area && node) {
        const own = drawLayer(node);
        const box = boxOf(layer), cut = onPage(box);
        if (!own || cut.w <= 0 || cut.h <= 0) continue;
        const paint = ink(own); // the area's shape in grey, never the designer's sample photo
        paint.globalCompositeOperation = 'source-in';
        paint.fillStyle = '#9a9a9a';
        paint.fillRect(0, 0, own.width, own.height);
        out.push({ keep: { name: keep.name, opacity: 1, blendMode: 'normal', effects: areaEffects(keep.effects) }, ...await store(own, box, cut), place: area });
        continue;
      }
      let mask: LayerNode['mask'];
      const hides = layer.mask && !layer.mask.disabled ? getLayerMaskImageData(layer) : undefined;
      if (hides) {
        const box = { x: layer.mask!.left ?? 0, y: layer.mask!.top ?? 0, w: hides.width, h: hides.height };
        mask = { ...await store(toCanvas(hides), box, box), color: layer.mask!.defaultColor ?? 0 };
      }
      if (layer.children) {
        const children = await walk(layer.children);
        if (children.length) { out.push({ keep, children, ...(mask ? { mask } : {}) }); base = true; }
        continue;
      }
      const box = boxOf(layer), cut = onPage(box);
      const own = cut.w > 0 && cut.h > 0 ? getLayerImageData(layer) : undefined;
      if (!own && !layer.adjustment) continue;
      out.push({ keep, ...(own ? await store(toCanvas(own), box, cut) : {}), ...(mask ? { mask } : {}) });
      base = true;
    }
    return out;
  };
  const children = await walk(psd.children ?? []);
  const lowest = nodes[0];
  const paper = !lowest || lowest.opacity < 1 || lowest.leaf.solid < 0.999 || area(onSheet(boxOf(lowest.layer), psd)) < psd.width * psd.height || holes.has(lowest.leaf.id);
  return pack({ width: Math.round(psd.width * by), height: Math.round(psd.height * by), children, paper, pixels }, pictures);
}

async function build(psd: Psd, choice: Choice): Promise<Built> {
  const nodes = visible(psd);
  measure(nodes, psd);
  const byId = new Map(nodes.map((n) => [n.leaf.id, n]));
  const removed = new Set(choice.removeTexts);
  // Areas drawn by hand have no layer: they lie on top of everything.
  const places = choice.places.map((p, i) => ({ id: p.id ?? -1 - i, box: p.id === null ? p.box : byId.get(p.id)?.leaf.box ?? p.box }));
  const holes = new Set(places.map((p) => p.id));
  const kept = nodes.filter((n) => !holes.has(n.leaf.id) && !(n.leaf.base !== undefined && holes.has(n.leaf.base)) && !removed.has(n.leaf.id));
  const { slotZ, layerZ } = drawingOrder(nodes.map((n) => n.leaf), places);
  const zOf = (n: Node) => layerZ.get(n.leaf.base ?? n.leaf.id) ?? 0;

  const W = psd.width, H = psd.height;
  const page = finished(psd, nodes);
  const context = ink(page);
  const behind = make(W, H);
  ink(behind).fillStyle = '#fff';
  ink(behind).fillRect(0, 0, W, H);
  paint(behind, kept.filter((n) => zOf(n) === 0));
  const patch = (shape: Canvas, box: Box) => { // shows `behind` where `shape` is
    const s = ink(shape);
    s.globalCompositeOperation = 'source-in';
    s.drawImage(behind, box.x, box.y, shape.width, shape.height, 0, 0, shape.width, shape.height);
    context.drawImage(shape, box.x, box.y);
  };

  const slots: Built['slots'] = [];
  const areas = new Map<number, Box & { z: number }>();
  const shapes: { box: Box; z: number; canvas: Canvas | null }[] = [];
  for (const { id, box: found } of places) {
    const node = byId.get(id);
    const z = slotZ.get(id)!;
    let box = onSheet(found, psd);
    if (box.w < W * 0.02 || box.h < H * 0.02) continue;
    if (!node) { slots.push({ x: box.x / W, y: box.y / H, w: box.w / W, h: box.h / H, z }); shapes.push({ box, z, canvas: null }); continue; }
    const shape = make(box.w, box.h);
    const own = drawLayer(node)!;
    // Only the outline matters: a half-transparent placeholder still holds a full photo.
    const { left = 0, top = 0 } = node.layer;
    ink(shape).drawImage(own, left - box.x, top - box.y);
    drop(own);
    const solid = coverage(shape)?.solid ?? 1;
    const plain = solid > 0.985;
    const line = plain ? insideLine(node.layer) : 0;
    let mask: Piece | undefined;
    if (!plain) {
      const scale = Math.min(1, 2400 / Math.max(box.w, box.h));
      const outline = make(box.w * scale, box.h * scale);
      const o = ink(outline);
      o.drawImage(shape, 0, 0, outline.width, outline.height);
      o.globalCompositeOperation = 'source-in';
      o.fillStyle = '#fff';
      o.fillRect(0, 0, outline.width, outline.height);
      mask = await piece(outline, W * scale);
      drop(outline);
    }
    if (line > 0 && line * 4 < Math.min(box.w, box.h)) {
      const inner = { x: box.x + line, y: box.y + line, w: box.w - 2 * line, h: box.h - 2 * line };
      const inset = make(inner.w, inner.h);
      ink(inset).drawImage(shape, -line, -line);
      drop(shape);
      box = inner;
      patch(inset, box);
      shapes.push({ box, z, canvas: inset });
    } else {
      patch(shape, box);
      shapes.push({ box, z, canvas: shape });
    }
    slots.push({ x: box.x / W, y: box.y / H, w: box.w / W, h: box.h / H, z, ...(mask ? { mask } : {}) });
    areas.set(id, { x: box.x / W, y: box.y / H, w: box.w / W, h: box.h / H, z });
  }

  // Outside the photos, nothing that lies above a removed text may go with it.
  if (removed.size) paint(behind, kept.filter((n) => zOf(n) > 0));
  for (const id of removed) {
    const node = byId.get(id);
    const own = node && drawLayer(node);
    if (!node || !own) continue;
    // The letters with their glow or shadow: the shape is spread out, with a soft
    // edge so that no line shows where it meets the shadow of something else.
    const fx = node.layer.effects;
    const reach = Math.ceil(Math.max(3, H * 0.004, ...[...(fx?.dropShadow ?? []), ...(fx?.stroke ?? []), ...(fx?.outerGlow ? [fx.outerGlow] : [])]
      .map((e) => (e.size?.value ?? 0) + ('distance' in e ? e.distance?.value ?? 0 : 0))));
    const box = boxOf(node.layer), room = reach * 2;
    const area = onSheet({ x: box.x - room, y: box.y - room, w: box.w + 2 * room, h: box.h + 2 * room }, psd);
    if (area.w <= 0 || area.h <= 0) { drop(own); continue; }
    const shape = make(area.w, area.h);
    const s = ink(shape);
    for (let ring = 0; ring <= 3; ring++) for (let a = 0; a < (ring ? 16 : 1); a++) {
      const r = (reach * 1.3 * ring) / 3;
      s.drawImage(own, box.x - area.x + r * Math.cos((a * Math.PI) / 8), box.y - area.y + r * Math.sin((a * Math.PI) / 8));
    }
    drop(own);
    const soft = make(area.w, area.h);
    ink(soft).filter = `blur(${reach / 4}px)`;
    ink(soft).drawImage(shape, 0, 0);
    ink(soft).filter = 'none';
    drop(shape);
    patch(soft, area);
    drop(soft);
  }
  drop(behind);

  const art: Built['art'] = [{ x: 0, y: 0, w: 1, h: 1, z: 0, piece: await piece(page, W) }];
  drop(page);

  // What lies on top of photos: only the part over them, since the page picture has the rest.
  for (const z of [...new Set(kept.map(zOf))].filter((v) => v > 0).sort((a, b) => a - b)) {
    const over = make(W, H);
    paint(over, kept.filter((n) => zOf(n) === z));
    if (hasPicture(psd)) {
      const under = make(W, H);
      const u = ink(under);
      for (const s of shapes) if (s.z < z) { if (s.canvas) u.drawImage(s.canvas, s.box.x, s.box.y); else u.fillRect(s.box.x, s.box.y, s.box.w, s.box.h); }
      const o = ink(over);
      o.globalCompositeOperation = 'destination-in';
      o.drawImage(under, 0, 0);
      drop(under);
    }
    const seen = coverage(over);
    if (seen) {
      const pad = Math.ceil(W / 400);
      const box = onSheet({ x: seen.box.x - pad, y: seen.box.y - pad, w: seen.box.w + 2 * pad, h: seen.box.h + 2 * pad }, psd);
      const cut = make(box.w, box.h);
      ink(cut).drawImage(over, -box.x, -box.y);
      art.push({ x: box.x / W, y: box.y / H, w: box.w / W, h: box.h / H, z, piece: await piece(cut, W) });
      drop(cut);
    }
    drop(over);
  }
  return { slots, art, layers: await keepLayers(psd, nodes, removed, areas, holes) };
}

self.onmessage = async (event: MessageEvent<Request>) => {
  const answer = (reply: Reply, move: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, move);
  try {
    const psd = open(await event.data.file.arrayBuffer());
    if (event.data.type === 'inspect') {
      const inspection = inspect(psd);
      answer({ inspection }, [inspection.preview]);
    } else answer({ built: await build(psd, event.data.choice) });
  } catch (err) {
    answer({ error: err instanceof RangeError ? 'This PSD is too large for this computer\'s memory. Close other tabs, or save it smaller.' : err instanceof Error ? err.message : 'This PSD could not be read.' });
  }
};
