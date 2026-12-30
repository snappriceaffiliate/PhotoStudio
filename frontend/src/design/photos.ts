/** Loads the album's photos: a small picture for page lists, the best online copy for editing,
 * and the studio's own originals (never uploaded) for printing. */
import { api } from '../api/client';
import { decode, extensionOf, JPEG_EXTENSIONS, RAW_EXTENSIONS } from '../compression/compress';
import type { AlbumPhoto, ArtUrls } from './types';

export type Quality = 'thumb' | 'screen' | 'best';
/** How many pictures stay loaded. PSD art has its own room, so it never pushes photos out. */
const LIMITS: Record<string, number> = { thumb: 260, screen: 24, best: 9, 'art-thumb': 300, 'art-screen': 60, 'art-best': 1 };
const groupOf = (id: string, quality: Quality) => (id.startsWith('art:') ? `art-${quality}` : quality);
const THUMB_WIDTH = 420;

/** Finds each photo's original in a chosen folder. A name that appears in several folders is
 * settled by the folder it is in; if that does not decide it, it counts as not found. */
export function matchOriginals<F extends { name: string }>(photos: Pick<AlbumPhoto, 'id' | 'filename' | 'relative_path'>[], files: F[], pathOf: (f: F) => string): Map<string, F> {
  const usable = files.filter((f) => [...JPEG_EXTENSIONS, ...RAW_EXTENSIONS].includes(extensionOf(f.name)) && !f.name.startsWith('.'));
  const stem = (name: string) => name.slice(0, name.length - extensionOf(name).length).toLowerCase();
  const group = (key: (f: F) => string) => {
    const map = new Map<string, F[]>();
    for (const f of usable) map.set(key(f), [...(map.get(key(f)) ?? []), f]);
    return map;
  };
  const byName = group((f) => f.name.toLowerCase()), byStem = group((f) => stem(f.name));
  const shared = (a: string, b: string) => {
    const x = a.toLowerCase().split('/').reverse(), y = b.toLowerCase().split('/').reverse();
    let n = 1; // folders only: the file names already match
    while (n < x.length && n < y.length && x[n] === y[n]) n++;
    return n;
  };
  const found = new Map<string, F>();
  for (const p of photos) {
    const options = byName.get(p.filename.toLowerCase()) ?? byStem.get(stem(p.filename)) ?? [];
    const scored = options.map((f) => ({ f, score: shared(pathOf(f), p.relative_path) })).sort((a, b) => b.score - a.score);
    if (scored.length && (scored.length === 1 || scored[0].score > scored[1].score)) found.set(p.id, scored[0].f);
  }
  return found;
}

export class PhotoStore {
  originals = new Map<string, File>();
  private photos = new Map<string, AlbumPhoto>();
  private kept = new Map<string, Promise<ImageBitmap>>();
  private ready = new Map<string, ImageBitmap>();
  private listeners = new Set<() => void>();
  private failed = new Set<string>();

  private art: ArtUrls = {};

  addArt(urls: ArtUrls | undefined) { this.art = { ...this.art, ...urls }; }
  /** The PSD's own layers of a template page. */
  async layers(name: string): Promise<Blob> {
    const url = this.art[name]?.layers;
    const answer = url ? await fetch(url) : undefined;
    if (!answer?.ok) throw new Error('The layers of this PSD page could not be loaded. Reload the page and try again.');
    return answer.blob();
  }
  artUrl(name: string): string | undefined { return this.art[name]?.screen; }

  setPhotos(photos: AlbumPhoto[]) { this.photos = new Map(photos.map((p) => [p.id, p])); }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private changed() { this.listeners.forEach((l) => l()); }

  setOriginals(files: Map<string, File>) {
    this.originals = files;
    for (const key of [...this.kept.keys()]) if (key.startsWith('best:')) this.drop(key);
    this.changed();
  }

  /** The picture if it is loaded; otherwise starts loading it and tells subscribers when it is. */
  now(id: string, quality: Quality): ImageBitmap | undefined {
    const key = `${groupOf(id, quality)}:${id}`;
    const picture = this.ready.get(key);
    if (picture) { void this.load(id, quality); return picture; }
    if (!this.failed.has(key)) void this.load(id, quality).then(() => this.changed(), () => { this.failed.add(key); });
    return quality === 'screen' ? this.ready.get(`${groupOf(id, 'thumb')}:${id}`) : undefined;
  }

  load(id: string, quality: Quality): Promise<ImageBitmap> {
    const group = groupOf(id, quality), key = `${group}:${id}`;
    const known = this.kept.get(key);
    if (known) {
      this.kept.delete(key); // move to the end: the oldest are dropped first
      this.kept.set(key, known);
      return known;
    }
    const picture = this.fetch(id, quality);
    this.kept.set(key, picture);
    picture.then((p) => { if (this.kept.get(key) === picture) this.ready.set(key, p); }, () => this.kept.delete(key));
    const same = [...this.kept.keys()].filter((k) => k.startsWith(`${group}:`));
    // The memory is freed once nothing draws from the picture any more, so nothing is closed here.
    for (const old of same.slice(0, Math.max(0, same.length - LIMITS[group]))) this.drop(old);
    return picture;
  }

  private drop(key: string) { this.kept.delete(key); this.ready.delete(key); }

  private async fetch(id: string, quality: Quality): Promise<ImageBitmap> {
    if (id.startsWith('art:')) {
      const urls = this.art[id.slice(4)];
      if (!urls) throw new Error('A picture of the PSD template is missing. Reload the page.');
      return picture(quality === 'best' ? urls.full : urls.screen, quality === 'thumb' ? THUMB_WIDTH : undefined);
    }
    const photo = this.photos.get(id);
    if (!photo) throw new Error('A photo is missing from this album. Reload the page.');
    const original = quality === 'best' ? this.originals.get(id) : undefined;
    if (original) return (await decode(original, extensionOf(original.name))).bitmap;
    if (quality !== 'thumb' && photo.has_hq) {
      try {
        const { url } = await api<{ url: string }>(`/photos/${id}/hq`);
        return await picture(url);
      } catch { /* the smaller copy below still works */ }
    }
    try {
      return await picture(photo.preview_url, quality === 'thumb' ? THUMB_WIDTH : undefined);
    } catch {
      throw new Error(`${photo.filename} could not be loaded. Reload the page and try again.`);
    }
  }
}

export async function picture(url: string, width?: number): Promise<ImageBitmap> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('The picture could not be loaded. Reload the page and try again.');
  return createImageBitmap(await response.blob(), width ? { resizeWidth: width, resizeQuality: 'high' } : undefined);
}
