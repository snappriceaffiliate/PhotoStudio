/** Full-screen photo editing: PhotoCraft, with a slim bar to save the page back to the album. */
import { useEffect, useRef, useState } from 'react';
import { useConfirm } from '../components/ConfirmDialog';
import { catchSaves, editorReady, EDITOR_URL, keepKeyboard, openInEditor, pressSave } from './photocraft';

interface Props {
  title: string;
  /** Makes the document to open. */
  prepare: () => Promise<Blob>;
  /** Puts the saved document into the album. */
  onSave: (psd: Blob) => Promise<void>;
  onClose: () => void;
}

export function PhotoEditor({ title, prepare, onSave, onClose }: Props) {
  const confirm = useConfirm();
  const frame = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<'starting' | 'open' | 'saving' | 'saved' | 'failed'>('starting');
  const [error, setError] = useState('');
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
      const document = work.current.prepare();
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
      frame.current?.focus();
    }
    start().catch(failed);
    return () => { current = false; };
  }, [name]);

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
          {state === 'failed' && error}
        </span>
        <button className="gold" disabled={state === 'starting' || state === 'saving'}
          onClick={() => { const win = frame.current?.contentWindow as (Window & typeof globalThis) | null; if (win) pressSave(win); }}>
          Save to album
        </button>
      </div>
      <iframe ref={frame} src={EDITOR_URL} title="PhotoCraft photo editor" />
    </div>
  );
}
