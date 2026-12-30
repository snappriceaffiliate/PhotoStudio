// @vitest-environment jsdom
/** Album Design: starting an album, laying it out, sharing it, and the client's answer. */
import axe from 'axe-core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { history } from '../design/AlbumEditorPage';
import { albumMessage } from '../design/FinishPanel';
import { printProblems } from '../design/finish';
import { templateFrom } from '../design/LayoutPanel';
import { LOOKS, NEUTRAL } from '../design/look';
import { catchSaves, openInEditor } from '../design/photocraft';
import { ConfirmProvider } from '../components/ConfirmDialog';
import { PhotoEditor } from '../design/PhotoEditor';
import { matchOriginals, PhotoStore } from '../design/photos';
import { moved } from '../design/Spread';
import { TEMPLATES } from '../design/templates';
import type { AlbumPage, Design } from '../design/types';
import { answerConfirm, callsTo, installBrowserMocks, mockApi, owner, press, renderApp, session, typeInto } from './harness';

installBrowserMocks();

const photos = [0, 1, 2, 3, 4].map((n) => ({
  id: `f${n}`, filename: `DSC_${n}.JPG`, relative_path: `Day 1/DSC_${n}.JPG`, width: 1200, height: 800, has_hq: false, thumb_url: `/${n}.webp`, preview_url: `/${n}.webp`,
}));
const album: Design = {
  id: 'd1', title: 'Priya and Arun', event_id: 'e1', event_title: 'Priya and Arun', from_folder: false, status: 'draft', page_count: 0, share_token: null,
  client_comment: '', answered_at: null, updated_at: '2026-12-26T10:00:00Z', pages: [], photos, watermarked: false, edited_urls: {},
};
const style = TEMPLATES[0].data.style;
const page = (id: string, ids: string[]): AlbumPage => ({
  id, style, slots: ids.map((_, i) => ({ x: i / 4, y: 0, w: 0.25, h: 1 })), photos: ids.map((x) => ({ id: x, cx: 0.5, cy: 0.5, zoom: 1, look: NEUTRAL })),
});
const routes = (extra = {}) => ({
  ...session(owner).routes, 'GET /api/v1/designs/d1': album, 'GET /api/v1/design-templates': [], 'GET /api/v1/design-looks': [], 'PATCH /api/v1/designs/d1': album, ...extra,
});

beforeAll(() => {
  // jsdom has no canvas: accept every drawing call.
  const context = new Proxy({}, { get: (_, key) => (key === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) : () => undefined), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as never);
});

async function violations() {
  const result = await axe.run(document.body, { runOnly: ['wcag2a', 'wcag2aa'], rules: { 'color-contrast': { enabled: false } } });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

describe('albums list', () => {
  it('starts an album from an event with a selection', async () => {
    const calls = mockApi(routes({
      'GET /api/v1/designs': [{ ...album, status: 'changes', client_comment: 'Swap page 2' }],
      'GET /api/v1/events': [{ id: 'e1', title: 'Priya and Arun', selected_count: 5 }, { id: 'e2', title: 'No picks', selected_count: 0 }],
      'POST /api/v1/designs': album,
    }));
    renderApp('/albums');
    expect(await screen.findByText('“Swap page 2”')).toBeTruthy();
    expect(screen.getByText('Changes asked')).toBeTruthy();
    const events = await screen.findByLabelText('Event');
    await within(events).findByRole('option', { name: 'Priya and Arun (5 selected)' });
    expect(within(events).queryByText(/No picks/)).toBeNull();
    expect(await violations()).toEqual([]);
    fireEvent.change(events, { target: { value: 'e1' } });
    press('Start album');
    expect(await screen.findByRole('heading', { name: 'Choose a template' })).toBeTruthy();
    expect(callsTo(calls, 'POST', '/api/v1/designs')[0].body).toEqual({ event_id: 'e1' });
  });
});

describe('the workspace', () => {
  it('places all photos from a template and saves', async () => {
    const calls = mockApi(routes());
    renderApp('/albums/d1');
    fireEvent.click(await screen.findByRole('button', { name: 'Use Classic white' }));
    expect(await screen.findByText('5 selected photos · 0 not placed')).toBeTruthy();
    expect(await violations()).toEqual([]);
    await waitFor(() => expect(callsTo(calls, 'PATCH', '/api/v1/designs/d1')).toHaveLength(1));
    const saved = (callsTo(calls, 'PATCH', '/api/v1/designs/d1')[0].body as { pages: AlbumPage[] }).pages;
    expect(saved.flatMap((p) => p.photos.map((x) => x.id)).sort()).toEqual(['f0', 'f1', 'f2', 'f3', 'f4']);
    expect(saved[0].photos[0].look).toEqual(LOOKS[0].data);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(await screen.findByText('5 selected photos · 5 not placed')).toBeTruthy();
  });

  it('takes a photo off, puts another in its place, and applies light to the whole album', async () => {
    const calls = mockApi(routes({ 'GET /api/v1/designs/d1': { ...album, pages: [page('a', ['f0', 'f1']), page('b', ['f2'])] } }));
    renderApp('/albums/d1');
    fireEvent.click(await screen.findByRole('button', { name: 'Frame 1' }));
    press('DSC_3.JPG, not placed');
    expect(await screen.findByRole('button', { name: 'DSC_0.JPG, not placed' })).toBeTruthy();
    press('Take off page');
    expect(await screen.findByRole('button', { name: 'Frame 2, empty' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Light' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Whole album' }));
    press('Warm wedding');
    await waitFor(() => {
      const last = callsTo(calls, 'PATCH', '/api/v1/designs/d1').at(-1)?.body as { pages: AlbumPage[] } | undefined;
      expect(last?.pages.map((p) => p.photos.map((x) => [x.id, x.look.warmth]))).toEqual([[['f1', 18]], [['f2', 18]]]);
    });
  });

  it('saves a template and a light preset', async () => {
    const calls = mockApi(routes({
      'GET /api/v1/designs/d1': { ...album, pages: [page('a', ['f0', 'f1'])] },
      'POST /api/v1/design-templates': { id: 't1', name: 'Ours', data: TEMPLATES[2].data }, 'POST /api/v1/design-looks': { id: 'l1', name: 'Glow', data: LOOKS[1].data },
    }));
    renderApp('/albums/d1');
    typeInto((await screen.findByLabelText('Template name')).getAttribute('aria-label')!, 'Ours');
    press('Save');
    expect(await screen.findByText(/Find Ours under Templates/)).toBeTruthy();
    expect((callsTo(calls, 'POST', '/api/v1/design-templates')[0].body as { data: { layouts: unknown[] } }).data.layouts.length).toBeGreaterThan(1);
    fireEvent.click(screen.getByRole('tab', { name: 'Light' }));
    typeInto('Preset name', 'Glow');
    press('Save');
    expect(await screen.findByRole('button', { name: 'Glow' })).toBeTruthy();
    press('Templates');
    expect(await screen.findByRole('button', { name: 'Use Ours' })).toBeTruthy();
  });

  it('says so when saving fails', async () => {
    mockApi(routes({ 'GET /api/v1/designs/d1': { ...album, pages: [page('a', ['f0'])] }, 'PATCH /api/v1/designs/d1': () => { throw new TypeError('offline'); } }));
    renderApp('/albums/d1');
    typeInto((await screen.findByLabelText('Album name')).getAttribute('aria-label')!, 'New name');
    expect(await screen.findByText('Not saved')).toBeTruthy();
  });
});

describe('the client', () => {
  const seen = { title: 'Priya and Arun', studio_name: 'Lens and Light', status: 'shared', comment: '', pages: ['/1.webp', '/2.webp'] };
  it('asks for changes, then approves', async () => {
    const calls = mockApi({ ...session().routes, 'GET /api/v1/album-preview/abc': seen, 'POST /api/v1/album-preview/abc': (c: { body: { answer: string; comment: string } }) => ({ ...seen, status: c.body.answer, comment: c.body.comment }) });
    renderApp('/album/abc');
    expect(await screen.findByText('1 of 2')).toBeTruthy();
    expect(await violations()).toEqual([]);
    press('Next page');
    expect(await screen.findByText('2 of 2')).toBeTruthy();
    press('Ask for changes');
    typeInto('What would you like changed? Mention the page number.', 'Page 2: lighter');
    press('Send to studio');
    expect(await screen.findByText(/Page 2: lighter/)).toBeTruthy();
    press('Approve album');
    await answerConfirm('Approve album');
    expect(await screen.findByText(/Album approved/)).toBeTruthy();
    expect(callsTo(calls, 'POST', '/api/v1/album-preview/abc').map((c) => (c.body as { answer: string }).answer)).toEqual(['changes', 'approved']);
  });
});

describe('rules behind the workspace', () => {
  it('undoes a whole drag in one step', () => {
    const start = { past: [], pages: [page('a', ['f0'])], future: [], tag: '' };
    const one = history(start, { type: 'set', pages: [page('b', [])], tag: 'drag1' });
    const two = history(one, { type: 'set', pages: [page('c', [])], tag: 'drag1' });
    expect(history(two, { type: 'undo' }).pages).toBe(start.pages);
    expect(history(history(two, { type: 'undo' }), { type: 'redo' }).pages).toBe(two.pages);
  });

  it('snaps frames to the fold and keeps them on the sheet', () => {
    const other = { x: 0.8, y: 0, w: 0.1, h: 0.2 };
    expect(moved({ x: 0.1, y: 0.1, w: 0.39, h: 0.3 }, 0.008, 0, false, [other]).x).toBeCloseTo(0.11);
    expect(moved({ x: 0.7, y: 0.5, w: 0.2, h: 0.3 }, 0.5, 0.5, false, [other])).toMatchObject({ x: 0.8, y: 0.7 });
    expect(moved({ x: 0.1, y: 0.1, w: 0.2, h: 0.3 }, -0.5, -0.5, true, []).h).toBe(0.05);
  });

  it('finds originals by folder, and never guesses between two', () => {
    const files = ['Wedding/Day 1/DSC_0.JPG', 'Wedding/Day 2/DSC_0.JPG', 'Wedding/Day 1/dsc_1.NEF', 'X/DSC_2.JPG', 'Y/DSC_2.JPG', 'Wedding/notes.txt'].map((path) => ({ name: path.split('/').at(-1)!, path }));
    const found = matchOriginals(photos, files, (f) => f.path);
    expect(found.get('f0')?.path).toBe('Wedding/Day 1/DSC_0.JPG');
    expect(found.get('f1')?.path).toBe('Wedding/Day 1/dsc_1.NEF');
    expect(found.has('f2')).toBe(false);
  });

  it('warns about photos without originals and small edited pages', () => {
    const store = new PhotoStore();
    store.setOriginals(new Map([['f0', new File([], 'a')]]));
    expect(printProblems([page('a', ['f0', 'f1']), { ...page('b', ['f2']), edited: { name: 'n', width: 5400, height: 1800 } }], store)).toEqual({ missing: ['f1'], smallPages: [2] });
  });

  it('makes a template that can hold any number of photos', () => {
    const { layouts } = templateFrom(page('a', ['f0', 'f1']), []);
    expect(layouts[0].slots).toEqual(page('a', ['f0', 'f1']).slots);
    expect(new Set(layouts.map((l) => l.slots.length))).toEqual(new Set([1, 2, 3, 4, 5, 6]));
  });

  it('writes the WhatsApp message', () => {
    expect(albumMessage('Priya', 'https://x/album/1', 'Lens')).toContain('*Priya* is ready to view');
  });

  it('covers the start screen of the photo editor, and offers another try when the page cannot be prepared', async () => {
    const prepare = vi.fn(async (onProgress: (text: string) => void): Promise<Blob> => { onProgress('Loading photo 1 of 2…'); throw new Error('A photo could not be loaded.'); });
    const onClose = vi.fn();
    render(<ConfirmProvider><PhotoEditor title="Page 1" prepare={prepare} onSave={async () => undefined} onClose={onClose} /></ConfirmProvider>);
    const start = () => {
      const frame = screen.getByTitle<HTMLIFrameElement>('PhotoCraft photo editor');
      expect(frame.hasAttribute('inert')).toBe(true);
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save to album' }).disabled).toBe(true);
      const document = window.document.implementation.createHTMLDocument();
      document.body.innerHTML = '<canvas id="photocraft_canvas"></canvas>';
      Object.defineProperty(frame, 'contentWindow', { value: { document } });
      fireEvent.load(frame);
    };
    start();
    expect(await screen.findByText('Loading photo 1 of 2…')).toBeTruthy();
    expect((await screen.findByRole('alert')).textContent).toBe('Page 1 could not be opened. A photo could not be loaded.');
    press('Try again');
    start();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(prepare).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getAllByRole('button', { name: /Back to album/ }).at(-1)!);
    expect(onClose).toHaveBeenCalled();
  });

  it('gives the page to the editor and catches only its own save', async () => {
    document.body.innerHTML = '<canvas id="photocraft_canvas"></canvas>';
    const transfer = { files: 'the file', items: { add: vi.fn() } };
    vi.stubGlobal('DataTransfer', function () { return transfer; });
    const chosen: unknown[] = [];
    const picker = document.createElement('input');
    picker.type = 'file';
    Object.defineProperty(picker, 'files', { set: (v) => chosen.push(v) });
    picker.addEventListener('change', () => { chosen.push('change'); setTimeout(() => new FileReader().readAsArrayBuffer(new Blob(['psd'])), 50); });
    // The first shortcut is lost, as in an editor that is still busy. Later ones ask only once.
    let presses = 0;
    document.getElementById('photocraft_canvas')!.addEventListener('keydown', () => { if (++presses > 1) { picker.click(); picker.click(); } });
    await openInEditor(window as never, new Blob(['psd']), 'Page 1.psd');
    expect(chosen).toEqual(['the file', 'change']);
    expect(presses).toBe(2);
    expect(Object.hasOwn(navigator, 'userActivation')).toBe(false);

    // Without a recent click, the editor shows its own box: it is filled in too.
    const canvas = document.getElementById('photocraft_canvas')!.cloneNode() as HTMLElement;
    document.body.replaceChildren(canvas);
    chosen.length = 0;
    canvas.addEventListener('keydown', () => {
      expect(navigator.userActivation.isActive).toBe(true);
      const box = document.createElement('div');
      box.id = 'rfd-overlay';
      const [ok, cancel] = ['Ok', 'Cancel'].map((text) => Object.assign(document.createElement('button'), { textContent: text }));
      ok.onclick = () => chosen.push('ok');
      cancel.onclick = () => chosen.push('cancel');
      box.append(picker, ok, cancel);
      document.body.append(box);
    }, { once: true });
    await openInEditor(window as never, new Blob(['psd']), 'Page 1.psd');
    expect(chosen).toEqual(['the file', 'change', 'ok']);
    document.getElementById('rfd-overlay')!.remove();
    await expect(openInEditor(window as never, new Blob(['psd']), 'Page 1.psd', 20)).rejects.toThrow('did not open the page');

    let n = 0;
    URL.createObjectURL = () => `blob:test/${n++}`;
    const passed = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const saves: Blob[] = [];
    catchSaves(window as never, 'Page 1.psd', (b) => saves.push(b));
    for (const name of ['Page 1.psd', 'Page 1.png']) {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(['x']));
      link.download = name;
      link.click();
    }
    expect(saves).toHaveLength(1);
    expect(passed).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
