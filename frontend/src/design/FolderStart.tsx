/** Starts an album from photos in a folder, for studios whose clients did not choose online. */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api/client';
import type { Progress } from '../upload/uploader';
import { addFolder, folderJob, MAX_FOLDER_PHOTOS, readFolder, watchFolderJobs, type FolderChoice } from './folder';
import type { Design } from './types';

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function folderNote({ files, rawSkipped, otherSkipped }: FolderChoice): string {
  return [
    `${count(files.length, 'photo')} found.`,
    rawSkipped ? `${count(rawSkipped, 'RAW file')} skipped, because the JPG is there too.` : '',
    otherSkipped ? `${count(otherSkipped, 'other file')} skipped. Only JPG and RAW photos can be used.` : '',
  ].filter(Boolean).join(' ');
}

export function FolderStart() {
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const album = useRef<Design | null>(null);
  const here = useRef(true);
  const [title, setTitle] = useState('');
  const [folder, setFolder] = useState<FolderChoice | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  useEffect(() => watchFolderJobs(() => { if (album.current) setProgress(folderJob(album.current.id)?.progress ?? null); }), []);

  const tooMany = !!folder && folder.files.length > MAX_FOLDER_PHOTOS;

  function choose(list: FileList | null) {
    if (!list?.length) return;
    const next = readFolder(list);
    setFolder(next);
    setTitle((t) => t || next.name.slice(0, 120));
    setError('');
  }

  async function start() {
    setBusy(true);
    setError('');
    try {
      // Trying again after a problem continues the same album.
      album.current ??= await api<Design>('/designs', { method: 'POST', body: { from_folder: true, title } });
      const { id, event_id } = album.current;
      await addFolder(id, event_id, folder!.files).ready;
      if (here.current) navigate(`/albums/${id}`);
    } catch (err) {
      if (!here.current) return;
      setError(err instanceof Error ? err.message : 'The album could not be started.');
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="from-folder">
      <h2 id="from-folder">From a folder</h2>
      <p className="muted">For photos your client has already chosen. The originals stay on this computer; only small copies are uploaded.</p>
      <input ref={input} type="file" multiple hidden aria-label="Folder of selected photos" onChange={(e) => { choose(e.target.files); e.target.value = ''; }}
        {...{ webkitdirectory: '' }} />
      {!folder ? <button onClick={() => input.current?.click()}>Choose folder</button> : (
        <>
          <p role="status">{folderNote(folder)}{tooMany && ` An album can hold up to ${MAX_FOLDER_PHOTOS}. Choose a folder with only the selected photos.`}</p>
          <form className="album-start" onSubmit={(e) => { e.preventDefault(); void start(); }}>
            <div className="field album-name">
              <label htmlFor="folder-album">Album name</label>
              <input id="folder-album" type="text" value={title} maxLength={120} required disabled={busy} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <button disabled={busy || tooMany || !folder.files.length || !title.trim()}>{busy ? 'Adding photos…' : error && album.current ? 'Try again' : 'Start album'}</button>
            {!busy && <button type="button" className="secondary" onClick={() => input.current?.click()}>Choose another folder</button>}
          </form>
          {busy && (
            <div className="folder-progress">
              <progress aria-label="Photos added" max={folder.files.length} value={progress ? progress.alreadyUploaded + progress.sent : 0} />
              <span className="muted">{progress ? progress.alreadyUploaded + progress.sent : 0} of {folder.files.length}</span>
            </div>
          )}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
