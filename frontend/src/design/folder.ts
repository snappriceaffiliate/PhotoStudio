/** Albums made from a folder on the studio's computer. Small copies are uploaded in the
 * background; the files themselves stay open here, so print quality works straight away. */
import { extensionOf, JPEG_EXTENSIONS, RAW_EXTENSIONS } from '../compression/compress';
import { EventUploader, toUploadFiles, type Progress, type UploadFile } from '../upload/uploader';
import type { AlbumPhoto } from './types';

/** More than a printed album can hold: almost certainly the whole shoot was chosen. */
export const MAX_FOLDER_PHOTOS = 500;

export interface FolderChoice { name: string; files: UploadFile[]; rawSkipped: number; otherSkipped: number }

/** The photos in a chosen folder. Where a RAW file has a JPG beside it, only the JPG is used. */
export function readFolder(list: FileList | File[]): FolderChoice {
  const all = [...list].filter((f) => !f.name.startsWith('.'));
  const photos = toUploadFiles(all);
  const stem = (path: string) => path.slice(0, path.length - extensionOf(path).length).toLowerCase();
  const jpegs = new Set(photos.filter((f) => JPEG_EXTENSIONS.includes(extensionOf(f.path))).map((f) => stem(f.path)));
  const files = photos.filter((f) => !(RAW_EXTENSIONS.includes(extensionOf(f.path)) && jpegs.has(stem(f.path))));
  return {
    name: all[0]?.webkitRelativePath.split('/')[0] ?? '',
    files, rawSkipped: photos.length - files.length, otherSkipped: all.length - photos.length,
  };
}

export interface FolderJob {
  files: Map<string, File>;
  progress: Progress | null;
  /** Settles once every photo can be used in the album; better copies may still be on their way. */
  ready: Promise<void>;
  running: boolean;
}

const jobs = new Map<string, FolderJob>();
const listeners = new Set<() => void>();
export const folderJob = (albumId: string) => jobs.get(albumId);
export const watchFolderJobs = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

const warn = (e: BeforeUnloadEvent) => e.preventDefault();
function changed() {
  if ([...jobs.values()].some((j) => j.running)) window.addEventListener('beforeunload', warn);
  else window.removeEventListener('beforeunload', warn);
  listeners.forEach((l) => l());
}

/** Uploads the photos to the album. Choosing the same folder again continues where it stopped. */
export function addFolder(albumId: string, eventId: string, files: UploadFile[]): FolderJob {
  const job: FolderJob = {
    files: new Map([...(jobs.get(albumId)?.files ?? []), ...files.map((f) => [f.path, f.file] as const)]),
    progress: null, running: true, ready: Promise.resolve(),
  };
  job.ready = new Promise<void>((resolve, reject) => {
    const uploader = new EventUploader((p) => {
      job.progress = p;
      if (p.phase === 'error') reject(new Error(p.message ? `The photos stopped uploading: ${p.message}` : 'The photos stopped uploading.'));
      else if (p.phase === 'hq' || p.phase === 'finishing' || p.phase === 'done') {
        if (p.done + p.alreadyUploaded > 0) resolve();
        else reject(new Error(p.failures[0] ? `No photo could be added. ${p.failures[0].path}: ${p.failures[0].reason}` : 'No photo could be added.'));
      }
      changed();
    });
    void uploader.run(eventId, files, {}).finally(() => { job.running = false; changed(); });
  });
  job.ready.catch(() => undefined); // whoever waits for it shows the problem
  jobs.set(albumId, job);
  changed();
  return job;
}

/** The files of a folder, by the photo each one became. */
export function originalsOf(job: FolderJob, photos: Pick<AlbumPhoto, 'id' | 'relative_path'>[]): Map<string, File> {
  return new Map(photos.flatMap((p) => { const file = job.files.get(p.relative_path); return file ? [[p.id, file] as const] : []; }));
}
