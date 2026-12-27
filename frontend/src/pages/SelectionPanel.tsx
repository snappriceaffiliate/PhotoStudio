import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { startAlbum } from '../design/AlbumsPage';
import { deleteEventAfterConfirm } from './eventActions';
import { useConfirm } from '../components/ConfirmDialog';
import { useCloseOnBack } from '../components/useCloseOnBack';
import { Lightbox } from '../components/Lightbox';

const PREVIEW_COUNT = 10;

interface SelectedPhoto {
  photo_id: string;
  relative_path: string;
  filename: string;
  album: string;
  note: string;
  thumb_url: string | null;
  preview_url: string | null;
  has_hq?: boolean;
}

interface SelectionData {
  count: number;
  duplicate_filenames: string[];
  results: SelectedPhoto[];
}

const DOWNLOADS = [
  { type: 'script-windows', label: 'Copy script for Windows', hint: 'Put it in the event folder and double-click it.' },
  { type: 'script-mac', label: 'Copy script for Mac', hint: 'Put it in the event folder; in Terminal run: bash copy-selected.sh' },
  { type: 'lightroom', label: 'Lightroom filter text', hint: 'Paste into Library Filter › Text › Filename › Contains.' },
  { type: 'csv', label: 'Spreadsheet (CSV)', hint: 'Folder, filename, album and note for each photo.' },
  { type: 'txt', label: 'Plain list', hint: 'One file path per line.' },
];

/** Stage 4: the selection has arrived, so offer the next job, copying the originals. */
function CopyToLocal({ eventId, count }: { eventId: string; count: number }) {
  return (
    <div className="copy-callout">
      <div>
        <strong>Ready to copy the {count} chosen {count === 1 ? 'photo' : 'photos'} from your originals</strong>
        <p className="muted">
          Opens the copy tool in a new tab with this selection already loaded. Choose your original photo folder and the
          chosen photos, with their RAW and sidecar files, are copied into a new <em>Selected</em> folder. Nothing is
          uploaded. Works in Chrome or Edge on a computer.
        </p>
      </div>
      <a className="button" href={`/copy/?event=${encodeURIComponent(eventId)}`} target="_blank" rel="noopener">
        Copy selected files to local
      </a>
    </div>
  );
}

/** The selected photos can go straight into an album. */
function DesignAlbum({ eventId }: { eventId: string }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function start() {
    setBusy(true);
    try {
      navigate(`/albums/${(await startAlbum(eventId)).id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The album could not be started. Try again.');
      setBusy(false);
    }
  }
  return (
    <div className="copy-callout">
      <div>
        <strong>Design the album</strong>
        <p className="muted">Choose a template and the selected photos are placed for you, ready to retouch and share.</p>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <button className="secondary" disabled={busy} onClick={() => void start()}>{busy ? 'Starting…' : 'Design album'}</button>
    </div>
  );
}

/** The client's selection: review it and download it in the studio's preferred form. */
export function SelectionPanel({ eventId, version, status }: { eventId: string; version: number; status: string }) {
  const [data, setData] = useState<SelectionData | null>(null);
  const [open, setOpen] = useState<SelectedPhoto | null>(null);
  useCloseOnBack(open !== null, () => setOpen(null));

  useEffect(() => {
    api<SelectionData>(`/events/${eventId}/selection`).then(setData).catch(() => setData(null));
  }, [eventId, version]);

  if (!data || data.count === 0) return null;
  const withNotes = data.results.filter((p) => p.note);

  return (
    <section className="panel">
      <h2>Client's selection <span className="muted">({data.count} photos)</span></h2>
      {status === 'submitted' && <CopyToLocal eventId={eventId} count={data.count} />}
      <DesignAlbum eventId={eventId} />
      <p className="muted">
        The copy scripts make a <strong>Selected</strong> folder with copies of the chosen originals, including RAW and
        sidecar files with the same name. Your originals are not changed.
      </p>
      <ul className="downloads">
        {DOWNLOADS.map((d) => (
          <li key={d.type}>
            <a className="button secondary" href={`/api/v1/events/${eventId}/export?type=${d.type}`} download>{d.label}</a>
            <span className="muted">{d.hint}</span>
          </li>
        ))}
      </ul>
      {data.duplicate_filenames.length > 0 && (
        <p className="warning">
          {data.duplicate_filenames.length} selected filename{data.duplicate_filenames.length > 1 ? 's are' : ' is'} also
          used in another folder (for example {data.duplicate_filenames[0]}). The copy scripts and CSV use the folder too;
          the Lightroom filter may also match the other file.
        </p>
      )}
      {withNotes.length > 0 && (
        <>
          <h3>Notes from the client</h3>
          <ul className="plain-list">
            {withNotes.map((p) => (
              <li key={p.photo_id}><code>{p.relative_path}</code>: {p.note}</li>
            ))}
          </ul>
        </>
      )}
      <ul className="photo-grid small">
        {data.results.slice(0, PREVIEW_COUNT).map((p) => (
          <li key={p.photo_id}>
            {p.thumb_url ? (
              <button className="thumb" onClick={() => setOpen(p)} title={`${p.relative_path}${p.note ? ` · ${p.note}` : ''}`}>
                <img src={p.thumb_url} alt={p.filename} loading="lazy" />
              </button>
            ) : (
              <div className="thumb removed" title={p.relative_path}>{p.filename}</div>
            )}
          </li>
        ))}
      </ul>
      {data.count > PREVIEW_COUNT && (
        <p className="muted">
          Showing {PREVIEW_COUNT} of {data.count}.{' '}
          <Link to={`/events/${eventId}/photos?tab=chosen`}>View all {data.count} chosen photos</Link>
        </p>
      )}
      {open?.preview_url && (
        <Lightbox key={open.photo_id} photoId={open.photo_id} small={open.preview_url} hasHq={!!open.has_hq} name={open.filename}
          caption={`${open.relative_path}${open.note ? ` · Note: ${open.note}` : ''}`} onClose={() => setOpen(null)} />
      )}
    </section>
  );
}

/** Archive closes the client gallery; images are removed 90 days later. */
export function ArchivePanel({ eventId, title, status, onChanged, onDeleted }: {
  eventId: string;
  title: string;
  status: string;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const confirm = useConfirm();
  const { user } = useAuth();
  const [error, setError] = useState('');

  async function remove() {
    setError('');
    try {
      if (await deleteEventAfterConfirm({ id: eventId, title }, confirm)) onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the event.');
    }
  }
  const archived = status === 'archived';

  async function toggle() {
    const ok = await confirm(archived
      ? { title: 'Reopen this event?', message: 'The client gallery opens again.', confirmLabel: 'Reopen event' }
      : {
          title: 'Archive this event?',
          message: 'The client gallery closes now, and the photo previews are deleted after 90 days. The selection list is kept.',
          confirmLabel: 'Archive event',
          danger: true,
        });
    if (!ok) return;
    setError('');
    try {
      await api(`/events/${eventId}/${archived ? 'unarchive' : 'archive'}`, { method: 'POST' });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change the event.');
    }
  }

  return (
    <div className="panel">
      <h2>{archived ? 'Archived' : 'Finish the event'}</h2>
      <p className="muted">
        {archived
          ? 'The client gallery is closed. Previews are deleted 90 days after archiving; the selection list stays.'
          : 'When printing is done, archive the event to close the gallery and free storage later.'}
      </p>
      {error && <p className="form-error">{error}</p>}
      <div className="actions">
        <button className="secondary" onClick={toggle}>{archived ? 'Reopen event' : 'Archive event'}</button>
        {user?.role === 'owner' && <button className="link danger" onClick={remove}>Delete event</button>}
      </div>
    </div>
  );
}
