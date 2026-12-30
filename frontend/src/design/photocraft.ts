/**
 * Hands an album page to PhotoCraft (the open-source photo editor in /photocraft/) and gets the
 * saved result back. PhotoCraft runs in a frame on our own site. It has no interface for this, so
 * the page is given to its file picker as a layered PSD, and its save, a download, is caught.
 */
import type { Layer } from 'ag-psd';
import { matchAreas, scaleKept, type LayerNode, type unpack } from './psd/layers';
import { artId, backToFront, contextOf, cutShape, drawPage, drawPhoto, makeCanvas, slotRect, visiblePart, type Picture, type PictureOf, type Rect } from './render';
import { ASPECT, type AlbumPage, type PlacedPhoto, type Slot } from './types';

export const EDITOR_URL = `${import.meta.env.BASE_URL}photocraft/index.html`;
export const PSD_TYPE = 'image/vnd.adobe.photoshop';

/** The page as a Photoshop document: a background, one masked layer per photo, and frames;
 * for a page from a PSD template, the PSD's own layers with the photos in them (`psd`). */
export async function pageToPsd(page: AlbumPage, width: number, pictureOf: PictureOf, nameOf: (id: string) => string, psd?: Awaited<ReturnType<typeof unpack>>): Promise<Blob> {
  const height = Math.round(width / ASPECT);
  const { style } = page;
  /** A photo in its frame: the frame is the layer's mask. */
  const photoLayer = (slot: Slot, photo: PlacedPhoto, picture: Picture) => {
    const r = slotRect(slot, style, width);
    const part = visiblePart(photo, picture.width, picture.height, r);
    const scale = r.w / part.w;
    // Some of the photo outside the frame goes along, hidden by the mask, so it can be moved.
    const extra = 0.2;
    const x0 = Math.max(0, part.x - part.w * extra), y0 = Math.max(0, part.y - part.h * extra);
    const x1 = Math.min(picture.width, part.x + part.w * (1 + extra)), y1 = Math.min(picture.height, part.y + part.h * (1 + extra));
    const more: Rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    const left = Math.round(r.x - (part.x - x0) * scale), top = Math.round(r.y - (part.y - y0) * scale);
    const canvas = drawPhoto(picture, photo, more, more.w * scale, more.h * scale, r.h, { x: r.x - left, y: r.y - top, w: r.w, h: r.h });
    const mask = makeCanvas(r.w, r.h);
    const m = contextOf(mask);
    m.fillStyle = '#000';
    m.fillRect(0, 0, r.w, r.h);
    m.fillStyle = '#fff';
    m.beginPath();
    const shape = slot.mask ? pictureOf(artId(slot.mask)) : undefined;
    if (shape) m.drawImage(shape, 0, 0, r.w, r.h); // white where the photo shows
    else {
      m.roundRect(0, 0, r.w, r.h, Math.min(style.radius * height, r.w / 2, r.h / 2));
      m.fill();
    }
    const layer: Layer = { name: nameOf(photo.id), canvas, left, top, mask: { left: r.x, top: r.y, right: r.x + r.w, bottom: r.y + r.h, defaultColor: 0, canvas: mask } };
    return { r, shape, layer };
  };
  if (psd) return layeredPsd(page, width, pictureOf, psd, photoLayer);

  const composite = makeCanvas(width, height);
  const whole = contextOf(composite);
  whole.fillStyle = style.background;
  whole.fillRect(0, 0, width, height);
  const background = makeCanvas(width, height);
  const base = contextOf(background);
  base.fillStyle = style.background;
  base.fillRect(0, 0, width, height);
  const children: Layer[] = [{ name: 'Page background', canvas: background, left: 0, top: 0 }];
  const outlines = style.border > 0 ? makeCanvas(width, height) : null;

  for (const item of backToFront(page)) {
    if ('art' in item) {
      const { art } = item, picture = pictureOf(artId(art.name));
      if (!picture) continue;
      const left = Math.round(art.x * width), top = Math.round(art.y * height);
      const canvas = makeCanvas(art.w * width, art.h * height);
      contextOf(canvas).drawImage(picture, 0, 0, canvas.width, canvas.height);
      whole.drawImage(canvas, left, top);
      children.push({ name: art.z === 0 ? 'Template background' : 'Template decoration', canvas, left, top });
      continue;
    }
    const { slot, i } = item;
    const photo = page.photos[i];
    const picture = photo && pictureOf(photo.id);
    if (!picture) continue;
    const { r, shape, layer } = photoLayer(slot, photo, picture);
    const { canvas, left, top } = layer as { canvas: HTMLCanvasElement; left: number; top: number };
    children.push(layer);
    whole.save();
    whole.beginPath();
    whole.roundRect(r.x, r.y, r.w, r.h, Math.min(style.radius * height, r.w / 2, r.h / 2));
    whole.clip();
    if (shape) {
      const cut = makeCanvas(r.w, r.h);
      contextOf(cut).drawImage(canvas, left - r.x, top - r.y);
      cutShape(cut, shape);
      whole.drawImage(cut, r.x, r.y);
    } else whole.drawImage(canvas, left, top);
    whole.restore();
    if (outlines && !shape) {
      for (const context of [contextOf(outlines), whole]) {
        context.strokeStyle = style.border_color;
        context.lineWidth = Math.max(1, style.border * height);
        context.beginPath();
        context.roundRect(r.x, r.y, r.w, r.h, Math.min(style.radius * height, r.w / 2, r.h / 2));
        context.stroke();
      }
    }
  }
  if (outlines) children.push({ name: 'Frame lines', canvas: outlines, left: 0, top: 0 });
  return writePage(composite, children);
}

async function writePage(composite: HTMLCanvasElement, children: Layer[]): Promise<Blob> {
  const { writePsd } = await import('ag-psd');
  const { width, height } = composite;
  const dpi = Math.round(width / 36);
  const bytes = writePsd({
    width, height, canvas: composite, children,
    imageResources: { resolutionInfo: { horizontalResolution: dpi, horizontalResolutionUnit: 'PPI', widthUnit: 'Inches', verticalResolution: dpi, verticalResolutionUnit: 'PPI', heightUnit: 'Inches' } },
  }, { noBackground: true });
  return new Blob([bytes], { type: PSD_TYPE });
}

/** A PSD template's page with its own layers. Each photo is clipped to the designer's area, so the
 * area's shape, shadow and lines apply to it. In an area that was moved or restyled in the album,
 * the photo gets a mask instead and the area is hidden. */
async function layeredPsd(page: AlbumPage, width: number, pictureOf: PictureOf, { tree, pictureAt }: Awaited<ReturnType<typeof unpack>>,
  photoLayer: (slot: Slot, photo: PlacedPhoto, picture: Picture) => { layer: Layer }): Promise<Blob> {
  const height = Math.round(width / ASPECT), sx = width / tree.width, sy = height / tree.height;
  const { style } = page;
  const plain = !style.gap && !style.radius && !style.border;
  const draw = async (at: [number, number], { x, y, w, h }: { x: number; y: number; w: number; h: number }) => {
    const left = Math.round(x * sx), top = Math.round(y * sy);
    const canvas = makeCanvas(w * sx, h * sy);
    const picture = await createImageBitmap(pictureAt(at));
    contextOf(canvas).drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    return { canvas, left, top };
  };
  const areas: NonNullable<LayerNode['place']>[] = [];
  const collect = (nodes: LayerNode[]) => nodes.forEach((n) => { if (n.place) areas.push(n.place); if (n.children) collect(n.children); });
  collect(tree.children);
  const matches = matchAreas(areas, page.slots);
  const placed = new Set(matches.map((m) => m.slot));
  const photoIn = (i: number) => {
    const slot = page.slots[i], photo = page.photos[i], picture = photo && pictureOf(photo.id);
    return slot && picture ? photoLayer(slot, photo, picture).layer : undefined;
  };
  let area = 0;
  const build = async (nodes: LayerNode[]): Promise<Layer[]> => {
    const layers: Layer[] = [];
    for (const node of nodes) {
      const layer: Layer = { ...scaleKept(node.keep, sx) };
      if (node.children) layer.children = await build(node.children);
      if (node.box && node.picture) Object.assign(layer, await draw(node.picture, node.box));
      if (node.mask) {
        const { canvas, left, top } = await draw(node.mask.picture, node.mask.box);
        layer.mask = { canvas, left, top, right: left + canvas.width, bottom: top + canvas.height, defaultColor: node.mask.color };
      }
      layers.push(layer);
      if (!node.place) continue;
      const { slot, moved } = matches[area++];
      const photo = photoIn(slot);
      if (photo && !moved && plain) layers.push({ ...photo, mask: undefined, clipping: true });
      else { layer.hidden = true; if (photo) layers.push(photo); }
    }
    return layers;
  };
  const children = await build(tree.children);
  if (tree.paper) {
    const canvas = makeCanvas(width, height), context = contextOf(canvas);
    context.fillStyle = style.background;
    context.fillRect(0, 0, width, height);
    children.unshift({ name: 'Page background', canvas, left: 0, top: 0 });
  }
  // Frames added by hand lie on top.
  page.slots.forEach((_, i) => { const photo = placed.has(i) ? undefined : photoIn(i); if (photo) children.push(photo); });
  if (style.border > 0) {
    const canvas = makeCanvas(width, height), context = contextOf(canvas);
    context.strokeStyle = style.border_color;
    context.lineWidth = Math.max(1, style.border * height);
    page.slots.forEach((slot, i) => {
      if (slot.mask || !page.photos[i]) return;
      const r = slotRect(slot, style, width);
      context.beginPath();
      context.roundRect(r.x, r.y, r.w, r.h, Math.min(style.radius * height, r.w / 2, r.h / 2));
      context.stroke();
    });
    children.push({ name: 'Frame lines', canvas, left: 0, top: 0 });
  }
  const composite = makeCanvas(width, height);
  drawPage(composite, page, width, pictureOf);
  return writePage(composite, children);
}

/** The finished picture inside a saved document. */
export async function psdToPicture(psd: Blob): Promise<HTMLCanvasElement> {
  const { readPsd } = await import('ag-psd');
  const { canvas } = readPsd(await psd.arrayBuffer(), { skipLayerImageData: true, skipThumbnail: true });
  if (!canvas) throw new Error('The photo editor did not save a finished picture. Save the page again.');
  return canvas;
}

type EditorWindow = Window & typeof globalThis;
const canvasOf = (win: EditorWindow) => win.document.getElementById('photocraft_canvas');

/** Resolves when PhotoCraft has started; it removes its own loading message then. */
export async function editorReady(win: EditorWindow, wait = 60_000): Promise<void> {
  const until = Date.now() + wait;
  while (Date.now() < until) {
    if (win.document.readyState === 'complete' && !canvasOf(win)) break; // not the editor's page
    if (canvasOf(win) && !win.document.getElementById('photocraft_loading')) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('The photo editor did not start. Use a recent Chrome or Edge on a computer, and reload the page.');
}

/** Presses a shortcut inside PhotoCraft: Ctrl on Windows and Linux, Cmd on a Mac. */
function press(win: EditorWindow, key: 's' | 'o'): void {
  const canvas = canvasOf(win);
  canvas?.focus();
  const mac = /Mac/.test(win.navigator.platform);
  for (const type of ['keydown', 'keyup']) {
    canvas?.dispatchEvent(new win.KeyboardEvent(type, { key, code: `Key${key.toUpperCase()}`, bubbles: true, cancelable: true, metaKey: mac, ctrlKey: !mac }));
  }
}
export const pressSave = (win: EditorWindow) => press(win, 's');

/** Shortcuts always reach the editor: its canvas loses the keyboard when a file picker closes. */
export function keepKeyboard(win: EditorWindow): void {
  win.addEventListener('keydown', (e) => {
    const canvas = canvasOf(win);
    if (!canvas || e.target !== win.document.body) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    canvas.focus();
    canvas.dispatchEvent(new win.KeyboardEvent('keydown', e));
  }, true);
}

/** Uses File > Open and answers its file picker. (A file dropped on the canvas is opened, but
 * PhotoCraft 0.24.6 then also places a flat copy of it on top.) Resolves once the page is on screen.
 *
 * A browser opens a file picker only within seconds of a click, and preparing a page can take longer.
 * PhotoCraft then shows a "Choose files / Ok / Cancel" box of its own instead of using the picker. As
 * the picker is never really opened here, it is told that there was a click; if the box still
 * appears, it is filled in. */
export async function openInEditor(win: EditorWindow, file: Blob, name: string, wait = 30_000): Promise<void> {
  const click = win.HTMLInputElement.prototype.click;
  const read = win.FileReader.prototype.readAsArrayBuffer;
  Object.defineProperty(win.navigator, 'userActivation', { configurable: true, value: { isActive: true, hasBeenActive: true } });
  let again: ReturnType<typeof setInterval> | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('The photo editor did not open the page. Try again.')), wait);
      let answered = false;
      win.FileReader.prototype.readAsArrayBuffer = function (this: FileReader, blob: Blob) {
        this.addEventListener('load', () => resolve(), { once: true });
        read.call(this, blob);
      };
      win.HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
        if (this.type !== 'file') { click.call(this); return; }
        if (answered) return;
        answer(this);
      };
      const answer = (input: HTMLInputElement) => {
        answered = true;
        clearInterval(again);
        const transfer = new win.DataTransfer();
        transfer.items.add(new win.File([file], name, { type: file.type }));
        input.files = transfer.files;
        input.dispatchEvent(new win.Event('change', { bubbles: true }));
      };
      // An editor that is still busy starting can miss the shortcut.
      press(win, 'o');
      again = setInterval(() => {
        const box = win.document.getElementById('rfd-overlay');
        const input = box?.querySelector<HTMLInputElement>('input[type=file]');
        if (!box || !input) { press(win, 'o'); return; }
        answer(input);
        box.querySelector('button')?.click(); // its first button is "Ok"
      }, 1_000);
    });
    // The document is read and drawn in the next few frames; before that its start screen shows.
    for (let i = 0; i < 12; i++) await new Promise((r) => win.requestAnimationFrame(r));
  } finally {
    clearInterval(again);
    clearTimeout(timer);
    Reflect.deleteProperty(win.navigator, 'userActivation'); // the browser's own answer again
    win.HTMLInputElement.prototype.click = click; // the editor's own File > Open works as usual
    win.FileReader.prototype.readAsArrayBuffer = read;
  }
}

/** Sends PhotoCraft's saves of `name` to the album. Everything else it exports still downloads. */
export function catchSaves(win: EditorWindow, name: string, onSave: (psd: Blob) => void): void {
  const blobs = new Map<string, Blob>();
  const create = win.URL.createObjectURL.bind(win.URL);
  win.URL.createObjectURL = (object: Blob | MediaSource) => {
    const url = create(object);
    if (object instanceof win.Blob) {
      blobs.set(url, object);
      setTimeout(() => blobs.delete(url), 10_000);
    }
    return url;
  };
  const click = win.HTMLAnchorElement.prototype.click;
  win.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    const blob = blobs.get(this.href);
    if (blob && this.download === name) { onSave(new Blob([blob], { type: PSD_TYPE })); return; }
    click.call(this);
  };
}

/* The layered document stays in this browser: it can be far larger than the finished picture. */
const STORE = 'pages';
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('picksnap-album-pages', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function inStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
/** `name` is the edited picture's name, so layers never belong to an older version of the page. */
export const keepLayers = (name: string, psd: Blob) => inStore('readwrite', (s) => s.put(psd, name)).then(() => true, () => false);
export const keptLayers = (name: string) => inStore<Blob | undefined>('readonly', (s) => s.get(name)).catch(() => undefined);
export const dropLayers = (name: string) => inStore('readwrite', (s) => s.delete(name)).then(() => undefined, () => undefined);
