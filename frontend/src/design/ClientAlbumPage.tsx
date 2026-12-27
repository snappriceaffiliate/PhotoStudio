/** What the client sees: the album as a book with turning pages, to approve or comment on. */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { api, ApiError } from '../api/client';
import { Logo } from '../components/Brand';
import { useConfirm } from '../components/ConfirmDialog';
import { Loading } from '../components/Layouts';
import { usePageTitle } from '../components/usePageTitle';
import type { DesignStatus } from './types';
import './design.css';

interface ClientAlbum { title: string; studio_name: string; status: DesignStatus; comment: string; pages: string[] }
const TURN_MS = 900;

export default function ClientAlbumPage() {
  const { token = '' } = useParams();
  const [album, setAlbum] = useState<ClientAlbum | null>(null);
  const [error, setError] = useState('');
  usePageTitle(album ? `${album.title} | ${album.studio_name}` : 'Your album');
  const path = `/album-preview/${encodeURIComponent(token)}`;
  useEffect(() => {
    let current = true;
    api<ClientAlbum>(path).then((a) => current && setAlbum(a)).catch((err) => current && setError(
      err instanceof ApiError && err.status === 404 ? 'This album link no longer works. Ask your studio for the new one.' : 'The album could not be opened. Check your connection and reload.',
    ));
    return () => { current = false; };
  }, [path]);
  if (error) return <main className="client-album centred"><p role="alert">{error}</p></main>;
  if (!album) return <Loading label="Opening your album" />;
  return (
    <main className="client-album">
      <header>
        <p>{album.studio_name}</p>
        <h1>{album.title}</h1>
      </header>
      <Book pages={album.pages} />
      <Answer album={album} path={path} onAnswer={setAlbum} />
      <footer><Logo size={20} onDark animate={false} /></footer>
    </main>
  );
}

function Book({ pages }: { pages: string[] }) {
  const [at, setAt] = useState(0);
  const [turning, setTurning] = useState<{ to: number } | null>(null);
  const touch = useRef<number | null>(null);
  const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const turn = useCallback((by: 1 | -1) => {
    const to = at + by;
    if (turning || to < 0 || to >= pages.length) return;
    if (still) { setAt(to); return; }
    setTurning({ to });
  }, [at, pages.length, still, turning]);
  useEffect(() => {
    if (!turning) return;
    const timer = setTimeout(() => { setAt(turning.to); setTurning(null); }, TURN_MS);
    return () => clearTimeout(timer);
  }, [turning]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('textarea, input')) return;
      if (e.key === 'ArrowRight') turn(1);
      if (e.key === 'ArrowLeft') turn(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [turn]);
  // The next pages load early, so a turn never shows an empty sheet.
  useEffect(() => { for (const url of pages.slice(at + 1, at + 3)) new Image().src = url; }, [at, pages]);

  const side = (page: number, right: boolean): CSSProperties => ({ backgroundImage: `url("${pages[page]}")`, backgroundPosition: right ? '100% 0' : '0 0' });
  const forward = turning ? turning.to > at : false;
  // While turning, each half under the leaf already shows the spread that will be there.
  const left = turning && !forward ? turning.to : at, right = turning && forward ? turning.to : at;
  return (
    <section className="book-area" aria-label="Album pages"
      onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        const by = touch.current === null ? 0 : e.changedTouches[0].clientX - touch.current;
        touch.current = null;
        if (Math.abs(by) > 40) turn(by < 0 ? 1 : -1);
      }}>
      <div className="book" role="img" aria-label={`Pages ${at + 1} of ${pages.length}`}>
        <div className="half" style={side(left, false)} />
        <div className="half right" style={side(right, true)} />
        {turning && (
          <div className={`leaf ${forward ? 'forward' : 'back'}`} style={{ animationDuration: `${TURN_MS}ms` }}>
            <div className="face" style={side(forward ? at : turning.to, true)} />
            <div className="face behind" style={side(forward ? turning.to : at, false)} />
          </div>
        )}
        <span className="fold" aria-hidden="true" />
      </div>
      <div className="book-controls">
        <button onClick={() => turn(-1)} disabled={at === 0} aria-label="Previous page">←</button>
        <span aria-live="polite">{at + 1} of {pages.length}</span>
        <button onClick={() => turn(1)} disabled={at === pages.length - 1} aria-label="Next page">→</button>
      </div>
      <p className="turn-phone">Turn your phone sideways for a larger view.</p>
    </section>
  );
}

function Answer({ album, path, onAnswer }: { album: ClientAlbum; path: string; onAnswer: (a: ClientAlbum) => void }) {
  const confirm = useConfirm();
  const [writing, setWriting] = useState(false);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function send(answer: 'approved' | 'changes', text = '') {
    setBusy(true);
    setError('');
    try {
      onAnswer(await api<ClientAlbum>(path, { method: 'POST', body: { answer, comment: text } }));
      setWriting(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.fields.comment?.[0] ?? err.message : 'That could not be sent. Try again.');
    } finally { setBusy(false); }
  }
  if (album.status === 'approved') return <p className="answer-done" role="status">Album approved. {album.studio_name} will take it from here.</p>;
  return (
    <section className="answer" aria-label="Your answer">
      {album.status === 'changes' && !writing && <p role="status">Your changes were sent to {album.studio_name}: “{album.comment}”</p>}
      {writing ? (
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void send('changes', comment.trim()); }}>
          <label htmlFor="changes">What would you like changed? Mention the page number.</label>
          <textarea id="changes" rows={4} maxLength={2000} required value={comment} onChange={(e) => setComment(e.target.value)} />
          <div>
            <button type="button" className="ghost" onClick={() => setWriting(false)}>Cancel</button>
            <button className="gold" disabled={busy || !comment.trim()}>Send to studio</button>
          </div>
        </form>
      ) : (
        <div>
          <button className="ghost" onClick={() => setWriting(true)}>Ask for changes</button>
          <button className="gold" disabled={busy} onClick={async () => {
            if (await confirm({ title: 'Approve this album?', message: `${album.studio_name} can then send it for printing.`, confirmLabel: 'Approve album' })) await send('approved');
          }}>Approve album</button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
