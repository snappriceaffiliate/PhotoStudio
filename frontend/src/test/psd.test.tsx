// @vitest-environment jsdom
/** Album templates made from PSD files. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { templateFrom } from '../design/LayoutPanel';
import { LOOKS, NEUTRAL } from '../design/look';
import { PhotoStore } from '../design/photos';
import { autoPlace, relayout } from '../design/place';
import type { Built, Choice, Inspection } from '../design/psd/messages';
import { byName, storePage, summary } from '../design/psd/PsdTemplate';
import { areaEffects, fitsEditor, matchAreas, pack, scaleKept, unpack, type LayerTree } from '../design/psd/layers';
import { drawingOrder, findPlaceholders, isHint, looksLikePhoto, photoInGroup, readingOrder, type Leaf } from '../design/psd/rules';
import { backToFront } from '../design/render';
import type { AlbumPhoto, Layout } from '../design/types';
import { callsTo, installBrowserMocks, mockApi, owner, press, renderApp, session } from './harness';

installBrowserMocks();

const SHEET = { width: 10800, height: 3600 };
const leaf = (id: number, name: string, kind: Leaf['kind'], [x, y, w, h]: number[], extra: Partial<Leaf> = {}): Leaf => ({ id, name, kind, box: { x, y, w, h }, solid: 1, ...extra });
const chosen = (leaves: Leaf[]) => findPlaceholders(leaves, SHEET).filter((p) => p.on).map((p) => p.id);
const background = leaf(0, 'Background', 'pixel', [0, 0, 10800, 3600]);

describe('finding placeholders', () => {
  it('takes shapes with a photo clipped to them, not their white frames', () => {
    expect(chosen([background, leaf(1, 'White frame', 'shape', [400, 400, 2200, 2600]), leaf(2, 'Rectangle 1', 'shape', [500, 500, 2000, 2400]), leaf(3, 'DSC_1', 'pixel', [300, 300, 2500, 2800], { base: 2 })])).toEqual([2]);
  });
  it('takes smart objects, but not decorations or a full-page texture', () => {
    expect(chosen([leaf(0, 'Texture', 'smart', [0, 0, 10800, 3600]), leaf(1, 'couple', 'smart', [500, 500, 2000, 2400], { solid: 0.78 }), leaf(2, 'Gold flower', 'smart', [4000, 1000, 1500, 1500]), leaf(3, 'splash 2', 'smart', [6000, 500, 3000, 2500]), leaf(4, 'ring', 'smart', [7000, 500, 2000, 2000], { solid: 0.2 })])).toEqual([1]);
  });
  it('goes by names, and by the group', () => {
    for (const name of ['Photo 1', 'IMG-02', 'your image here', 'Photo Frame 3', 'Placeholder']) expect(looksLikePhoto(name), name).toBe(true);
    for (const name of ['Photo background', 'imagination', 'Layer 4', 'photo border']) expect(looksLikePhoto(name), name).toBe(false);
    const card = leaf(1, 'card', 'shape', [400, 400, 2200, 2800]), hole = leaf(2, 'Layer', 'pixel', [500, 500, 2000, 2400]), pin = leaf(3, 'pin', 'pixel', [1400, 380, 90, 90]);
    expect(photoInGroup([card, hole, pin])).toBe(hole);
  });
  it('falls back to pasted photos only when nothing else says "photo"', () => {
    const pasted = leaf(1, 'Layer 1', 'pixel', [500, 500, 4000, 2600]);
    expect(chosen([background, pasted])).toEqual([1]);
    expect(chosen([background, pasted, leaf(2, 'Photo 1', 'shape', [6000, 500, 4000, 2600])])).toEqual([2]);
    expect(chosen([background])).toEqual([]);
  });
  it('drops "Place photo here" but keeps names', () => {
    const hole = [{ x: 500, y: 500, w: 2000, h: 2400 }];
    expect(isHint(leaf(1, '', 'text', [700, 1500, 900, 200], { text: 'Place photo here' }), hole)).toBe(true);
    expect(isHint(leaf(2, '', 'text', [700, 100, 900, 200], { text: 'Place photo here' }), hole)).toBe(false);
    expect(isHint(leaf(3, '', 'text', [700, 1500, 900, 200], { text: 'Rahul & Sneha' }), hole)).toBe(false);
  });
  it('numbers the left page first, then the right one, row by row', () => {
    const at = (name: string, x: number, y: number) => ({ name, box: { x, y, w: 2000, h: 1000 } });
    const places = [at('right', 6000, 100), at('low', 300, 2000), at('second', 2600, 80), at('first', 300, 200)];
    expect(readingOrder(places, SHEET.width).map((p) => p.name)).toEqual(['first', 'second', 'low', 'right']);
  });
  it('keeps decorations above the photos they cover, and frames below their own photo', () => {
    const leaves = [background, leaf(1, 'frame a', 'shape', [0, 0, 2000, 2000]), leaf(2, 'a', 'shape', [100, 100, 1800, 1800]), leaf(3, 'frame b', 'shape', [1500, 0, 2000, 2000]), leaf(4, 'b', 'shape', [1950, 100, 1500, 1800]), leaf(5, 'flower', 'pixel', [100, 1500, 500, 500])];
    const { slotZ, layerZ } = drawingOrder(leaves, [leaves[4], leaves[2]]);
    expect([slotZ.get(2), slotZ.get(4)]).toEqual([10, 20]);
    expect([0, 1, 3, 5].map((id) => layerZ.get(id))).toEqual([0, 0, 15, 15]);
  });
});

const photo = (n: number, tall = false): AlbumPhoto => ({ id: `f${n}`, filename: `${n}.jpg`, relative_path: `${n}.jpg`, width: tall ? 800 : 1200, height: tall ? 1200 : 800, has_hq: false, thumb_url: `/${n}`, preview_url: `/${n}` });
const psdPage = (name: string, ...boxes: number[][]): Layout => ({ slots: boxes.map(([x, w], i) => ({ x, y: 0, w, h: 1, z: (i + 1) * 10 })), art: [{ name, x: 0, y: 0, w: 1, h: 1, z: 0 }] });
const style = { background: '#ffffff', gap: 0, radius: 0, border: 0, border_color: '#ffffff' };

describe('laying out PSD pages', () => {
  const layouts = [psdPage('a', [0, 0.5], [0.5, 0.5]), psdPage('b', [0, 0.22], [0.3, 0.22]), psdPage('c', [0, 0.5])];
  it('keeps the page order and the photo order, and repeats from the first page', () => {
    const pages = autoPlace([1, 2, 3, 4, 5, 6, 7, 8].map((n) => photo(n)), { style, layouts }, NEUTRAL);
    expect(pages.map((p) => p.art![0].name)).toEqual(['a', 'b', 'c', 'a', 'c']);
    expect(pages.flatMap((p) => p.photos.map((x) => x.id))).toEqual(['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8']);
  });
  it('fills 20 pages of 15 with 300 photos, in order', () => {
    const page = (n: number) => psdPage(`p${n}`, ...Array.from({ length: 15 }, (_, i) => [i / 15, 0.5]));
    const pages = autoPlace(Array.from({ length: 300 }, (_, i) => photo(i + 1)), { style, layouts: Array.from({ length: 20 }, (_, i) => page(i + 1)) }, NEUTRAL);
    expect(pages.map((p) => p.art![0].name)).toEqual(Array.from({ length: 20 }, (_, i) => `p${i + 1}`));
    expect(pages.flatMap((p) => p.photos.map((x) => x.id))).toEqual(Array.from({ length: 300 }, (_, i) => `f${i + 1}`));
  });
  it('trades places only for a photo that would be badly cropped', () => {
    const mixed = psdPage('m', [0, 0.5], [0.1, 0.22], [0.5, 0.5], [0.6, 0.5]);
    const [page] = autoPlace([photo(1, true), photo(2), photo(3), photo(4)], { style, layouts: [mixed] }, NEUTRAL);
    expect(page.photos.map((p) => p.id)).toEqual(['f2', 'f1', 'f3', 'f4']);
  });
  it('says how the photos fit', () => {
    expect(summary(300, 20, 300)).toBe('300 photo areas on 20 pages, and your album has 300 photos.');
    expect(summary(4, 1, 9)).toContain('the pages repeat');
    expect(summary(9, 3, 4)).toContain('not added');
  });
  it('leaves frames empty when too few photos are left', () => {
    const [page] = autoPlace([photo(1)], { style, layouts: [layouts[0]] }, LOOKS[0].data);
    expect([page.slots.length, page.photos.length]).toEqual([2, 1]);
  });
  it('takes the art along when the page changes or is saved as a template', () => {
    const [page] = autoPlace([photo(1), photo(2)], { style, layouts: [layouts[0]] }, NEUTRAL);
    expect(relayout(page, layouts[1], new Map()).art![0].name).toBe('b');
    expect(relayout(page, { slots: layouts[1].slots }, new Map()).art).toBeUndefined();
    expect(templateFrom(page, []).layouts).toEqual([layouts[0]]);
  });
  it('draws from back to front', () => {
    const order = backToFront({ slots: [{ x: 0, y: 0, w: 1, h: 1, z: 20 }, { x: 0, y: 0, w: 1, h: 1, z: 10 }, { x: 0, y: 0, w: 1, h: 1 }], art: [{ name: 'over', x: 0, y: 0, w: 1, h: 1, z: 15 }, { name: 'back', x: 0, y: 0, w: 1, h: 1, z: 0 }] });
    expect(order.map((o) => ('art' in o ? o.art.name : o.i))).toEqual(['back', 1, 'over', 0, 2]);
  });
  it('loads the print picture only for print', async () => {
    const store = new PhotoStore();
    store.addArt({ a: { full: '/full.webp', screen: '/screen.webp' } });
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { asked.push(url); return new Response('x'); }));
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1, height: 1 })));
    await store.load('art:a', 'screen');
    await store.load('art:a', 'best');
    expect(asked).toEqual(['/screen.webp', '/full.webp']);
    await expect(store.load('art:gone', 'screen')).rejects.toThrow('PSD template is missing');
  });
});

const inspected = vi.fn<(file: File) => Promise<Inspection>>();
const built = vi.fn<(file: File, choice: Choice) => Promise<Built>>();
vi.mock('../design/psd/client', () => ({ inspectPsd: (f: File) => inspected(f), buildPsd: (f: File, c: Choice) => built(f, c) }));
const piece = () => ({ full: new Blob(['f']), screen: new Blob(['s']) });
const names = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `n${i}`, full: `https://put.test/n${i}-full`, screen: `https://put.test/n${i}-screen` }));

beforeEach(() => {
  const context = new Proxy({}, { get: (_, key) => (key === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) : () => undefined), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as never);
  inspected.mockReset();
  built.mockReset();
});

describe('adding a PSD template', () => {
  it('shows what was found, takes corrections, uploads and offers the template', async () => {
    inspected.mockImplementation(async (file) => {
      if (file.name.includes('3')) throw new Error('This page is 12 × 30 inch.');
      return {
        ...SHEET, preview: { width: 1600, height: 533 } as ImageBitmap, notes: [],
        places: [{ id: 4, box: { x: 500, y: 500, w: 2000, h: 2400 }, on: true }, { id: 6, box: { x: 6000, y: 500, w: 3000, h: 2400 }, on: false }],
        texts: [{ id: 9, text: 'Rahul & Sneha', box: { x: 0, y: 0, w: 900, h: 90 }, keep: true }],
      };
    });
    built.mockResolvedValue({ slots: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.6, z: 10, mask: piece() }], art: [{ x: 0, y: 0, w: 1, h: 1, z: 0, piece: piece() }] });
    const design = { id: 'd1', title: 'A', event_id: 'e1', event_title: 'A', from_folder: false, status: 'draft', page_count: 0, share_token: null, client_comment: '', answered_at: null, updated_at: '2026-12-28T10:00:00Z', pages: [], photos: [photo(1), photo(2)], watermarked: false, edited_urls: {} };
    const put = { 'PUT /n0-full': {}, 'PUT /n0-screen': {}, 'PUT /n1-full': {}, 'PUT /n1-screen': {} };
    const calls = mockApi({
      ...session(owner).routes, ...put, 'GET /api/v1/designs/d1': design, 'PATCH /api/v1/designs/d1': design, 'GET /api/v1/design-templates': [], 'GET /api/v1/design-looks': [],
      'POST /api/v1/design-art': names(2), 'POST /api/v1/design-templates': (c: { body: object }) => ({ id: 't1', ...c.body, art_urls: {} }),
    });
    renderApp('/albums/d1');
    fireEvent.change(await screen.findByLabelText('PSD album pages'), { target: { files: [new File(['x'], 'Royal 10.psd'), new File(['x'], 'Royal 2.psd'), new File(['x'], 'Royal 3.psd')] } });
    expect(await screen.findByText('Royal 3.psd: This page is 12 × 30 inch.')).toBeTruthy();
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(within(dialog).queryByText(/^Reading/)).toBeNull());
    expect((within(dialog).getByLabelText('Template name') as HTMLInputElement).value).toBe('Royal');
    expect(within(screen.getByRole('navigation', { name: 'PSD pages' })).getAllByRole('listitem').map((b) => b.textContent)).toEqual(['Page 1Photo 1Royal 2.psd', 'Page 2Photo 2Royal 10.psd']);
    expect((await axe.run(dialog, { runOnly: ['wcag2a', 'wcag2aa'], rules: { 'color-contrast': { enabled: false } } })).violations.map((v) => v.id)).toEqual([]);
    press('Not a photo area, 2');
    press('Add photo area');
    expect(screen.getByRole('button', { name: 'Remove photo area 3' })).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Rahul & Sneha'));
    // The numbers go on from the page before, and follow the order of the pages.
    press('Page 2Photo 4Royal 10.psd');
    expect(screen.getByRole('button', { name: 'Photo area 4' })).toBeTruthy();
    const items = () => within(screen.getByRole('navigation', { name: 'PSD pages' })).getAllByRole('listitem');
    const dataTransfer = { setData: () => undefined };
    fireEvent.dragStart(items()[1], { dataTransfer });
    fireEvent.dragOver(items()[0], { dataTransfer });
    expect(items()[0].getAttribute('data-drag')).toBe('before');
    fireEvent.drop(items()[0], { dataTransfer });
    expect(items().map((b) => b.textContent)).toEqual(['Page 1Photo 1Royal 10.psd', 'Page 2Photos 2 to 4Royal 2.psd']);
    // An area that is turned off and on again becomes the last on its page.
    press('Not a photo area, 2');
    press('Photo area 1');
    expect(screen.getByRole('button', { name: 'Photo area 1' }).style.left).toBe(`${(6000 / 10800) * 100}%`);
    press('Photo area 1');
    press('Move page down');
    expect(items()[1].textContent).toBe('Page 2No photosRoyal 10.psd');
    expect(screen.getByText('1 page has no photo area and will be left out.')).toBeTruthy();
    press('Save template');
    expect(await screen.findByRole('button', { name: 'Use Royal' })).toBeTruthy();
    expect(built).toHaveBeenCalledTimes(1);
    const [file, choice] = built.mock.calls[0];
    expect([file.name, choice.places.map((p) => p.id), choice.removeTexts]).toEqual(['Royal 2.psd', [4, 6, null], [9]]);
    expect((callsTo(calls, 'POST', '/api/v1/design-templates')[0].body as { data: { layouts: Layout[] } }).data.layouts).toEqual([
      { slots: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.6, z: 10, mask: 'n1' }], art: [{ x: 0, y: 0, w: 1, h: 1, z: 0, name: 'n0' }] },
    ]);
  });

  it('keeps the check open when saving fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"detail":"No room"}', { status: 400 })));
    await expect(storePage({ slots: [], art: [{ x: 0, y: 0, w: 1, h: 1, z: 0, piece: piece() }] })).rejects.toThrow('No room');
    expect(byName([new File([], 'p10.psd'), new File([], 'p9.psd')]).map((f) => f.name)).toEqual(['p9.psd', 'p10.psd']);
  });
});

describe("the PSD's own layers", () => {
  const px = (value: number) => ({ units: 'Pixels' as const, value });
  it('packs the layers and their pictures into one file', async () => {
    const tree: LayerTree = { width: 7200, height: 2400, paper: false, pixels: 5, children: [{ keep: { name: 'Fleurs é' }, box: { x: 0, y: 0, w: 5, h: 1 }, picture: [3, 5] }] };
    const { tree: read, pictureAt } = await unpack(await pack(tree, [new Blob(['one']), new Blob(['three'])]));
    expect(read).toEqual(tree);
    expect(await pictureAt(read.children[0].picture!).text()).toBe('three');
  });
  it('scales lengths, texts and shapes, but not angles or colours', () => {
    const kept = scaleKept({
      name: 'Title', opacity: 0.5, effects: { dropShadow: [{ size: px(10), angle: 90, color: { r: 1, g: 2, b: 3 } }] },
      text: { text: 'Our day', transform: [2, 0, 0, 2, 100, 50] },
      vectorMask: { paths: [{ open: false, fillRule: 'even-odd', knots: [{ linked: true, points: [10, 20, 10, 20, 10, 20] }] }] },
    }, 0.5);
    expect(kept.effects!.dropShadow![0]).toEqual({ size: px(5), angle: 90, color: { r: 1, g: 2, b: 3 } });
    expect(kept.text).toEqual({ text: 'Our day', transform: [1, 0, 0, 1, 50, 25] });
    expect(kept.vectorMask!.paths[0].knots[0].points).toEqual([5, 10, 5, 10, 5, 10]);
    expect(kept.opacity).toBe(0.5);
  });
  it('keeps the shadow of a photo area, not a colour that would cover the photo', () => {
    expect(Object.keys(areaEffects({ solidFill: [{ opacity: 1 }], dropShadow: [{ size: px(4) }] })!)).toEqual(['dropShadow']);
  });
  it('finds the frame of each photo area, also after the album moved or removed it', () => {
    const at = (x: number, z: number) => ({ x, y: 0, w: 0.2, h: 1, z });
    // Area 1 is where it was, 2 was moved, 3 was removed; a frame was added by hand.
    expect(matchAreas([at(0, 10), at(0.3, 20), at(0.6, 30)], [at(0.35, 20), at(0.000004, 10), { x: 0.8, y: 0, w: 0.2, h: 1 }]))
      .toEqual([{ slot: 1, moved: false }, { slot: 0, moved: true }, { slot: -1, moved: true }]);
  });
  it('makes heavy pages smaller, so the editor opens them without a warning', () => {
    expect(fitsEditor(7200 * 2400, 60e6)).toBe(true);
    expect(fitsEditor(10800 * 3600, 107e6)).toBe(false); // measured: 1.5 GB
  });
  it('uploads the layers with the page', async () => {
    const calls = mockApi({
      'POST /api/v1/design-art': names(2).map((n) => ({ ...n, layers: `https://put.test/${n.name}-layers` })),
      'PUT /n0-full': {}, 'PUT /n0-screen': {}, 'PUT /n1-layers': {},
    });
    const layout = await storePage({ slots: [], art: [{ x: 0, y: 0, w: 1, h: 1, z: 0, piece: piece() }], layers: new Blob(['layers']) });
    expect(layout.layers).toBe('n1');
    expect(calls.map((c) => c.path)).toEqual(['/api/v1/design-art', '/n0-full', '/n0-screen', '/n1-layers']);
  });
});
