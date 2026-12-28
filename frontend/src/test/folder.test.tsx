// @vitest-environment jsdom
/** Starting an album from a folder on the computer. */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { folderStatus } from '../design/AlbumEditorPage';
import { originalsOf, readFolder, type FolderJob } from '../design/folder';
import { folderNote } from '../design/FolderStart';
import { LOOKS } from '../design/look';
import { autoPlace } from '../design/place';
import { TEMPLATES } from '../design/templates';
import { MAX_PAGES, type AlbumPhoto } from '../design/types';
import type { Progress, UploadFile } from '../upload/uploader';
import { answerConfirm, callsTo, installBrowserMocks, mockApi, owner, press, renderApp, session, typeInto } from './harness';

installBrowserMocks();

const uploads: { eventId: string; files: UploadFile[] }[] = [];
let outcome: Partial<Progress> = {};
vi.mock('../upload/uploader', async (original) => ({
  ...(await original<object>()),
  EventUploader: class {
    private onProgress: (p: Progress) => void;
    constructor(onProgress: (p: Progress) => void) { this.onProgress = onProgress; }
    async run(eventId: string, files: UploadFile[]) {
      uploads.push({ eventId, files });
      this.onProgress({ phase: 'done', total: files.length, done: files.length, sent: files.length, alreadyUploaded: 0, prepared: files.length, failures: [], hqTotal: 0, hqSent: 0, hqMissed: 0, bytesSent: 0, startedAt: 0, ...outcome });
    }
  },
}));

const file = (path: string) => {
  const f = new File(['x'], path.split('/').at(-1)!);
  Object.defineProperty(f, 'webkitRelativePath', { value: path });
  return f;
};
const photo = (n: number, path = `DSC_${n}.JPG`): AlbumPhoto => ({ id: `f${n}`, filename: path, relative_path: path, width: 1200, height: n % 3 ? 800 : 1800, has_hq: false, thumb_url: `/${n}.webp`, preview_url: `/${n}.webp` });
const album = (id: string, photos: AlbumPhoto[] = []) => ({
  id, title: 'Kavya', event_id: `event-${id}`, event_title: 'Kavya', from_folder: true, status: 'draft', page_count: 0, share_token: null, client_comment: '', answered_at: null,
  updated_at: '2026-12-28T10:00:00Z', pages: [], photos, watermarked: false, edited_urls: {},
});
const base = { ...session(owner).routes, 'GET /api/v1/designs': [], 'GET /api/v1/events': [], 'GET /api/v1/design-templates': [], 'GET /api/v1/design-looks': [] };

beforeEach(() => {
  uploads.length = 0;
  outcome = {};
  const context = new Proxy({}, { get: (_, key) => (key === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) : () => undefined), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as never);
});

describe('start from a folder', () => {
  it('uploads the folder to a new album and opens the templates', async () => {
    const calls = mockApi({ ...base, 'POST /api/v1/designs': album('n1'), 'GET /api/v1/designs/n1': album('n1', [photo(1), photo(2)]) });
    renderApp('/albums');
    fireEvent.change(await screen.findByLabelText('Folder of selected photos'), { target: { files: [file('Kavya/DSC_1.JPG'), file('Kavya/DSC_2.JPG'), file('Kavya/DSC_2.NEF'), file('Kavya/list.txt')] } });
    expect(await screen.findByText(/2 photos found\. 1 RAW file skipped, because the JPG is there too\. 1 other file skipped/)).toBeTruthy();
    expect((screen.getByLabelText('Album name') as HTMLInputElement).value).toBe('Kavya');
    typeInto('Album name', 'Kavya wedding');
    press('Start album');
    expect(await screen.findByRole('heading', { name: 'Choose a template' })).toBeTruthy();
    expect(callsTo(calls, 'POST', '/api/v1/designs')[0].body).toEqual({ from_folder: true, title: 'Kavya wedding' });
    expect(uploads[0].eventId).toBe('event-n1');
    expect(uploads[0].files.map((f) => f.path)).toEqual(['DSC_1.JPG', 'DSC_2.JPG']);
  });

  it('continues the same album after a problem', async () => {
    outcome = { phase: 'error', message: 'offline', done: 0 };
    const calls = mockApi({ ...base, 'POST /api/v1/designs': album('n2'), 'GET /api/v1/designs/n2': album('n2', [photo(1)]) });
    renderApp('/albums');
    fireEvent.change(await screen.findByLabelText('Folder of selected photos'), { target: { files: [file('Kavya/DSC_1.JPG')] } });
    press('Start album');
    expect(await screen.findByText('The photos stopped uploading: offline')).toBeTruthy();
    outcome = {};
    press('Try again');
    expect(await screen.findByRole('heading', { name: 'Choose a template' })).toBeTruthy();
    expect(callsTo(calls, 'POST', '/api/v1/designs')).toHaveLength(1);
  });

  it('refuses a whole shoot, and shows a plan limit from the server', async () => {
    mockApi({ ...base, 'POST /api/v1/designs': () => new Response(JSON.stringify({ detail: 'Your plan allows 1 active event.' }), { status: 402 }) });
    renderApp('/albums');
    const input = await screen.findByLabelText('Folder of selected photos');
    fireEvent.change(input, { target: { files: Array.from({ length: 501 }, (_, i) => file(`All/${i}.JPG`)) } });
    expect(await screen.findByText(/An album can hold up to 500/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Start album' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { files: [file('Few/1.JPG')] } });
    press('Start album');
    expect(await screen.findByText('Your plan allows 1 active event.')).toBeTruthy();
    expect(uploads).toHaveLength(0);
  });

  it('adds more photos to an open album', async () => {
    let photos = [photo(1)];
    mockApi({ ...base, 'GET /api/v1/designs/n3': () => album('n3', photos) });
    renderApp('/albums/n3');
    expect(await screen.findByRole('heading', { name: 'Choose a template' })).toBeTruthy();
    photos = [photo(1), photo(2)];
    fireEvent.change(screen.getByLabelText('Folder of photos to add'), { target: { files: [file('Kavya/DSC_2.JPG')] } });
    expect(await screen.findByText('2 selected photos · 2 not placed')).toBeTruthy();
    expect(uploads[0].eventId).toBe('event-n3');
    fireEvent.click(screen.getByRole('tab', { name: 'Share & print' }));
    expect(await screen.findByText('1 of 2 originals connected.')).toBeTruthy();
  });

  it('says which files go when a folder album is deleted', async () => {
    const calls = mockApi({ ...base, 'GET /api/v1/designs': [album('n4')], 'DELETE /api/v1/designs/n4': null });
    renderApp('/albums');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Kavya' }));
    expect(await answerConfirm('Delete album')).toContain('The photos on your computer stay.');
    await waitFor(() => expect(callsTo(calls, 'DELETE', '/api/v1/designs/n4')).toHaveLength(1));
  });
});

describe('rules', () => {
  it('keeps a RAW file only when it has no JPG beside it', () => {
    const { files } = readFolder([file('A/one/1.NEF'), file('A/two/1.jpg'), file('A/two/1.NEF'), file('A/.DS_Store')]);
    expect(files.map((f) => f.path)).toEqual(['one/1.NEF', 'two/1.jpg']);
    expect(folderNote({ name: 'A', files, rawSkipped: 0, otherSkipped: 0 })).toBe('2 photos found.');
  });

  it('connects each original by its place in the folder', () => {
    const job = { files: new Map([['a/1.jpg', file('A/a/1.jpg')], ['b/1.jpg', file('A/b/1.jpg')]]) } as FolderJob;
    expect(originalsOf(job, [photo(7, 'b/1.jpg'), photo(8, 'c/1.jpg')])).toEqual(new Map([['f7', job.files.get('b/1.jpg')]]));
  });

  it('reports photos that could not be added', () => {
    const progress = { phase: 'done', failures: [{ path: 'bad.jpg', reason: 'x' }] } as unknown as Progress;
    expect(folderStatus({ running: false, progress } as FolderJob)).toBe('1 could not be added: bad.jpg');
  });

  it('keeps long albums within the page limit', () => {
    const many = Array.from({ length: 300 }, (_, i) => photo(i));
    for (const t of TEMPLATES) expect(autoPlace(many, t.data, LOOKS[0].data, 2).length, t.name).toBeLessThanOrEqual(MAX_PAGES);
    const placed = autoPlace(many, TEMPLATES[0].data, LOOKS[0].data, 2).flatMap((p) => p.photos.map((x) => x.id));
    expect(new Set(placed).size).toBe(placed.length);
  });
});
