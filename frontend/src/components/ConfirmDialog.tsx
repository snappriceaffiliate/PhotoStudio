import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';

/**
 * PickSnap's own "are you sure?" dialog, in place of the browser's grey confirm box.
 *
 *   const confirm = useConfirm();
 *   if (!(await confirm({ title: 'Remove Ravi?', message: '…', confirmLabel: 'Remove', danger: true }))) return;
 *
 * `typeToConfirm` asks for that exact text first (used before deleting an event).
 * Escape, Cancel and a click outside all answer "no". Focus starts on Cancel for risky
 * actions and returns to where it was afterwards.
 */
export interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  typeToConfirm?: string;
}

type Ask = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Ask | null>(null);

export function useConfirm(): Ask {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error('useConfirm must be used inside ConfirmProvider');
  return ask;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<{ options: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null);
  const ask = useCallback<Ask>((options) => new Promise((resolve) => setRequest({ options, resolve })), []);
  const answer = (ok: boolean) => {
    request?.resolve(ok);
    setRequest(null);
  };
  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      {request && <ConfirmBox options={request.options} onAnswer={answer} />}
    </ConfirmContext.Provider>
  );
}

function ConfirmBox({ options, onAnswer }: { options: ConfirmOptions; onAnswer: (ok: boolean) => void }) {
  const { title, message, confirmLabel, cancelLabel = 'Cancel', danger = false, typeToConfirm } = options;
  const id = useId();
  const [typed, setTyped] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const matches = !typeToConfirm || typed.trim() === typeToConfirm.trim();

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    (inputRef.current ?? (danger ? cancelRef.current : confirmRef.current))?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onAnswer(false);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      before?.focus?.();
    };
    // Runs once per dialog; onAnswer changes identity on every render of the provider.
  }, []);

  return (
    <div className="dialog-backdrop confirm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onAnswer(false)}>
      <div className="dialog confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby={`${id}-title`}
        aria-describedby={message ? `${id}-text` : undefined}>
        <span className={danger ? 'confirm-icon danger' : 'confirm-icon'} aria-hidden="true">
          {danger ? (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
            </svg>
          ) : (
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" />
            </svg>
          )}
        </span>
        <h2 id={`${id}-title`}>{title}</h2>
        {message && <div className="confirm-text" id={`${id}-text`}>{message}</div>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (matches) onAnswer(true);
          }}
        >
          {typeToConfirm && (
            <label className="field confirm-type">
              <span>Type <strong>{typeToConfirm}</strong> to confirm</span>
              <input ref={inputRef} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
            </label>
          )}
          <div className="confirm-actions">
            <button ref={cancelRef} type="button" className="secondary" onClick={() => onAnswer(false)}>{cancelLabel}</button>
            <button ref={confirmRef} type="submit" className={danger ? 'danger-button' : undefined} disabled={!matches}>
              {confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
