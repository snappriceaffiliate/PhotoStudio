/** The studio's albums, and starting one from an event whose client has chosen photos or a folder. */
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api/client';
import { useConfirm } from '../components/ConfirmDialog';
import { SkeletonRows } from '../components/Skeletons';
import { usePageTitle } from '../components/usePageTitle';
import { FolderStart } from './FolderStart';
import { STATUS_LABELS, type Design, type DesignStatus, type DesignSummary } from './types';
import './design.css';

interface EventRow { id: string; title: string; selected_count: number }
const CHIP: Record<DesignStatus, string> = { draft: '', shared: 'status-shared', changes: 'status-attention', approved: 'status-submitted' };

export const startAlbum = (eventId: string) => api<Design>('/designs', { method: 'POST', body: { event_id: eventId } });

export function AlbumsPage() {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [albums, setAlbums] = useState<DesignSummary[] | null>(null);
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  usePageTitle('Albums | PickSnap');
  useEffect(() => {
    api<DesignSummary[]>('/designs').then(setAlbums).catch(() => setError('Could not load your albums. Refresh to try again.'));
    api<EventRow[]>('/events').then((rows) => setEvents(rows.filter((e) => e.selected_count > 0))).catch(() => setEvents([]));
  }, []);

  async function start() {
    setBusy(true);
    setError('');
    try {
      navigate(`/albums/${(await startAlbum(chosen)).id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The album could not be started.');
      setBusy(false);
    }
  }
  async function remove(album: DesignSummary) {
    if (!(await confirm({ title: `Delete ${album.title}?`, message: album.from_folder
      ? 'The album, the client\'s link and the online copies of the photos are deleted. The photos on your computer stay.'
      : 'The album design and the client\'s link are deleted. The event and its photos stay.', confirmLabel: 'Delete album', danger: true }))) return;
    try {
      await api(`/designs/${album.id}`, { method: 'DELETE' });
      setAlbums((all) => all && all.filter((a) => a.id !== album.id));
    } catch { setError('The album could not be deleted. Try again.'); }
  }

  return (
    <>
      <div className="page-header"><h1>Albums</h1></div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="album-ways">
      <section className="panel" aria-labelledby="from-event">
        <h2 id="from-event">From an event</h2>
        {events && events.length === 0 ? (
          <p className="muted">Once a client has chosen photos in an <Link to="/events">event</Link>, it appears here.</p>
        ) : (
          <>
          <p className="muted">For photos your client chose in PickSnap.</p>
          <div className="album-start">
            <label>Event
              <select value={chosen} onChange={(e) => setChosen(e.target.value)}>
                <option value="">Choose an event</option>
                {events?.map((e) => <option key={e.id} value={e.id}>{e.title} ({e.selected_count} selected)</option>)}
              </select>
            </label>
            <button disabled={!chosen || busy} onClick={() => void start()}>{busy ? 'Starting…' : 'Start album'}</button>
          </div>
          </>
        )}
      </section>
      <FolderStart />
      </div>
      {!albums && !error && <SkeletonRows />}
      {albums && albums.length > 0 && (
        <ul className="album-list">
          {albums.map((a) => (
            <li key={a.id} className="panel">
              <div>
                <h2><Link to={`/albums/${a.id}`}>{a.title}</Link></h2>
                <p className="muted">{a.from_folder ? 'From a folder' : a.event_title} · {a.page_count} page{a.page_count === 1 ? '' : 's'} · changed {new Date(a.updated_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</p>
                {a.client_comment && <p className="album-comment">“{a.client_comment}”</p>}
              </div>
              <span className={`status ${CHIP[a.status]}`}>{STATUS_LABELS[a.status]}</span>
              <button className="secondary" onClick={() => void remove(a)} aria-label={`Delete ${a.title}`}>Delete</button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
