/** Full-screen photo editing: PhotoCraft, with a slim bar to save the page back to the album. */
import { useEffect, useRef, useState } from 'react';
import { useConfirm } from '../components/ConfirmDialog';
import { catchSaves, editorReady, EDITOR_URL, keepKeyboard, openInEditor, pressSave } from './photocraft';

interface Props {
  title: string;
  /** Makes the document to open. */
  prepare: (onProgress: (text: string) => void) => Promise<Blob>;
  /** Puts the saved document into the album. */
  onSave: (psd: Blob) => Promise<void>;
  onClose: () => void;
}

/** Trying again starts the editor afresh. */
export function PhotoEditor(props: Props) {
  const [attempt, setAttempt] = useState(0);
  return <Editor key={attempt} {...props} onRetry={() => setAttempt((n) => n + 1)} />;
}

function Editor({ title, prepare, onSave, onClose, onRetry }: Props & { onRetry: () => void }) {
  const confirm = useConfirm();
  const frame = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<'starting' | 'open' | 'saving' | 'saved' | 'failed'>('starting');
  const [error, setError] = useState('');
  // PhotoCraft's own start screen asks for a file, so it stays covered until the page is open.
  const [covered, setCovered] = useState(true);
  const [doing, setDoing] = useState('');
  const work = useRef({ prepare, onSave });
  useEffect(() => { work.current = { prepare, onSave }; });
  const name = `${title}.psd`;

  useEffect(() => {
    let current = true;
    const failed = (err: unknown) => {
      if (!current) return;
      setState('failed');
      setError(err instanceof Error ? err.message : 'The photo editor could not open this page.');
    };
    async function start() {
      const document = work.current.prepare((text) => { if (current) setDoing(text); });
      document.catch(() => undefined);
      const element = frame.current;
      if (!element) return;
      if (element.contentDocument?.URL === 'about:blank' || element.contentDocument?.readyState !== 'complete') {
        await new Promise((resolve) => element.addEventListener('load', resolve, { once: true }));
      }
      const win = element.contentWindow as (Window & typeof globalThis) | null;
      if (!win || !current) return;
      await editorReady(win);
      const file = await document;
      if (!current) return;
      setDoing('Opening it in the photo editor…');
      let saving = Promise.resolve();
      keepKeyboard(win);
      // Anything done after a save may be a new change, so closing asks again.
      const worked = (e: Event) => {
        const key = e as KeyboardEvent;
        if (e.type === 'keydown' && (['Control', 'Meta', 'Shift', 'Alt'].includes(key.key) || ((key.ctrlKey || key.metaKey) && key.key.toLowerCase() === 's'))) return;
        setState((s) => (s === 'saved' ? 'open' : s));
      };
      win.addEventListener('pointerdown', worked, true);
      win.addEventListener('keydown', worked, true);
      catchSaves(win, name, (psd) => {
        saving = saving.then(async () => {
          setState('saving');
          setError('');
          try {
            await work.current.onSave(psd);
            if (current) setState('saved');
          } catch (err) {
            failed(err);
          }
        });
      });
      await openInEditor(win, file, name);
      if (!current) return;
      setState('open');
      setCovered(false);
    }
    start().catch(failed);
    return () => { current = false; };
  }, [name]);

  useEffect(() => { if (!covered) frame.current?.focus(); }, [covered]);

  async function close() {
    if (state === 'saving') return;
    const leave = state === 'saved' || state === 'failed' || state === 'starting' || await confirm({
      title: 'Close the photo editor?', message: 'Changes you have not saved to the album will be lost.', confirmLabel: 'Close editor',
    });
    if (leave) onClose();
  }

  return (
    <div className="photo-editor" role="dialog" aria-modal="true" aria-label={`Photo editor: ${title}`}>
      <div className="photo-editor-bar">
        <button className="ghost" onClick={() => void close()} disabled={state === 'saving'}>← Back to album</button>
        <strong>{title}</strong>
        <span role="status" className={state === 'failed' ? 'bad-text' : ''}>
          {state === 'starting' && 'Opening the page…'}
          {state === 'open' && 'Press Ctrl+S or ⌘S to save to the album'}
          {state === 'saving' && 'Saving to the album…'}
          {state === 'saved' && 'Saved to the album'}
          {state === 'failed' && !covered && error}
        </span>
        <button className="gold" disabled={covered || state === 'saving'}
          onClick={() => { const win = frame.current?.contentWindow as (Window & typeof globalThis) | null; if (win) pressSave(win); }}>
          Save to album
        </button>
      </div>
      <div className="photo-editor-stage">
        <iframe ref={frame} src={EDITOR_URL} title="PhotoCraft photo editor" inert={covered} />
        {covered && (
          <div className="photo-editor-cover">
            {state === 'failed' ? (
              <>
                <p role="alert"><strong>{title} could not be opened.</strong> {error}</p>
                <div><button className="gold" onClick={onRetry}>Try again</button> <button className="ghost" onClick={onClose}>Back to album</button></div>
              </>
            ) : <><span className="photo-editor-wait" aria-hidden="true" /><p>{doing || 'Starting the photo editor…'}</p></>}
          </div>
        )}
      </div>
    </div>
  );
}
