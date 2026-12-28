/** Finished pages: the client's preview pictures, the print files, and pages from the photo editor. */
import { api, apiUpload } from '../api/client';
import { keepLayers, psdToPicture } from './photocraft';
import { picture, type PhotoStore } from './photos';
import { artId, artOf, contextOf, drawPage, makeCanvas, toBlob, withDpi, type Picture } from './render';
import { ASPECT, EDIT_WIDTH, PRINT_WIDTH, SHEET, type AlbumPage, type Design, type DesignSummary, type Edited } from './types';

const CLIENT_WIDTH = 2000;
const CLIENT_BYTES = 1000 * 1024;

export async function finishedPage(page: AlbumPage, width: number, store: PhotoStore, editedUrl?: string): Promise<HTMLCanvasElement> {
  const canvas = makeCanvas(width, width / ASPECT);
  if (page.edited && editedUrl) {
    contextOf(canvas).drawImage(await picture(editedUrl), 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  const pictures = new Map<string, Picture>();
  for (const { id } of page.photos) pictures.set(id, await store.load(id, 'best'));
  for (const name of artOf(page)) pictures.set(artId(name), await store.load(artId(name), width > CLIENT_WIDTH ? 'best' : 'screen'));
  drawPage(canvas, page, width, (id) => pictures.get(id));
  return canvas;
}

export async function shareWithClient(design: Design, pages: AlbumPage[], store: PhotoStore, onProgress: (done: number) => void): Promise<DesignSummary> {
  const names: string[] = [];
  for (const page of pages) {
    const canvas = await finishedPage(page, CLIENT_WIDTH, store, page.edited ? design.edited_urls[page.edited.name] : undefined);
    let quality = 0.86;
    let blob = await toBlob(canvas, 'image/webp', quality);
    while (blob.size > CLIENT_BYTES && quality > 0.4) blob = await toBlob(canvas, 'image/webp', (quality -= 0.12));
    names.push((await apiUpload<{ name: string }>(`/designs/${design.id}/previews`, 'page', blob, 'page.webp')).name);
    onProgress(names.length);
  }
  return api<DesignSummary>(`/designs/${design.id}/share`, { method: 'POST', body: { pages: names } });
}

/** Stores the finished picture of an edited page, and keeps its layers in this browser. */
export async function saveEditedPage(designId: string, psd: Blob): Promise<{ edited: Edited; layersKept: boolean; url: string }> {
  const canvas = await psdToPicture(psd);
  if (Math.abs(canvas.width / canvas.height - ASPECT) > 0.02) {
    throw new Error(`The page must keep its ${SHEET.label} shape. Undo the crop or size change, then save again.`);
  }
  const jpeg = await toBlob(canvas, 'image/jpeg', 0.95);
  const { name, url } = await api<{ name: string; url: string }>(`/designs/${designId}/edited`, { method: 'POST' });
  const stored = await fetch(url, { method: 'PUT', body: jpeg, headers: { 'Content-Type': 'image/jpeg' } });
  if (!stored.ok) throw new Error('The edited page could not be stored. Check your connection, then save again.');
  return { edited: { name, width: canvas.width, height: canvas.height }, layersKept: await keepLayers(name, psd), url: URL.createObjectURL(jpeg) };
}

interface FolderPicker { showDirectoryPicker?: (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle> }

/** Chooses where print files go: a folder, or normal downloads where the browser has no folder access. */
export async function chooseOutput(): Promise<(name: string, file: Blob) => Promise<void>> {
  const pick = (window as unknown as FolderPicker).showDirectoryPicker;
  if (pick) {
    const folder = await pick.call(window, { mode: 'readwrite' });
    return async (name, file) => {
      const writer = await (await folder.getFileHandle(name, { create: true })).createWritable();
      await writer.write(file);
      await writer.close();
    };
  }
  return async (name, file) => { download(name, file); };
}

export function download(name: string, file: Blob) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
}

export const fileSafe = (name: string) => name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Album';

export async function printPages(design: Design, pages: AlbumPage[], store: PhotoStore, write: (name: string, file: Blob) => Promise<void>, onProgress: (done: number) => void) {
  for (const [i, page] of pages.entries()) {
    const canvas = await finishedPage(page, PRINT_WIDTH, store, page.edited ? design.edited_urls[page.edited.name] : undefined);
    const jpeg = await withDpi(await toBlob(canvas, 'image/jpeg', 0.95), SHEET.dpi);
    canvas.width = canvas.height = 0; // a print page holds about 150 MB: free it now
    await write(`${fileSafe(design.title)} ${String(i + 1).padStart(2, '0')}.jpg`, jpeg);
    onProgress(i + 1);
  }
}

/** What would print badly: photos without a connected original, and pages edited at screen size. */
export function printProblems(pages: AlbumPage[], store: PhotoStore): { missing: string[]; smallPages: number[] } {
  const missing = new Set<string>();
  const smallPages: number[] = [];
  pages.forEach((page, i) => {
    if (page.edited) { if (page.edited.width < EDIT_WIDTH) smallPages.push(i + 1); return; }
    for (const { id } of page.photos) if (!store.originals.has(id)) missing.add(id);
  });
  return { missing: [...missing], smallPages };
}
