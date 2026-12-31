import { useEffect, useRef, type CSSProperties, type TouchEvent } from 'react';
import { useCloseOnBack } from './useCloseOnBack';
import './mosaic.css';

export interface Picture { url: string; small_url?: string; width: number; height: number }

const shape = (p: Picture) => p.width / p.height;

/**
 * Split photos into bands that use the full width: one large with two beside it, then a row,
 * then the mirror image. A band is as wide as its photos' own shapes add up to, so photos
 * are shown whole; only very tall bands are trimmed.
 */
export function bands<T extends Picture>(photos: T[]) {
  const out: { kind: 'lead' | 'row'; flip: boolean; photos: T[]; ratio: number }[] = [];
  for (let i = 0; i < photos.length;) {
    const left = photos.length - i;
    const take = left === 4 ? 2 : Math.min(3, left);
    const group = photos.slice(i, i + take);
    const n = out.length;
    const lead = take === 3 && n % 2 === 0
      ? shape(group[0]) + 1 / (1 / shape(group[1]) + 1 / shape(group[2])) : 0;
    const kind = lead >= 1.5 ? 'lead' as const : 'row' as const;
    const ratio = kind === 'lead' ? lead : group.reduce((sum, p) => sum + shape(p), 0);
    out.push({ kind, flip: n % 4 === 2, photos: group, ratio: Math.max(take === 1 ? 1.2 : 1.5, ratio) });
    i += take;
  }
  return out;
}

/** Photos laid out as a mosaic. Pressing one calls `onOpen` with its place in `photos`. */
export function Mosaic({ photos, by, first = 1, onOpen }: {
  photos: Picture[]; by: string; first?: number; onOpen: (index: number) => void;
}) {
  const tile = (p: Picture) => {
    const at = photos.indexOf(p);
    return (
      <button key={p.url} type="button" className="mosaic-tile" style={{ '--ratio': shape(p) } as CSSProperties}
        aria-label={`Open photo ${at + first} by ${by}`} onClick={() => onOpen(at)}>
        <img src={p.small_url ?? p.url} alt="" width={p.width} height={p.height} loading="lazy" decoding="async" />
      </button>
    );
  };
  return (
    <div className="mosaic">
      {bands(photos).map((band) => (
        <div key={band.photos[0].url} className={`mosaic-band ${band.kind}${band.flip ? ' flip' : ''} of-${band.photos.length}`}
          style={{ '--band': band.ratio } as CSSProperties}>
          {band.kind === 'lead' ? (
            <>
              {tile(band.photos[0])}
              <div className="mosaic-stack" style={{ '--ratio': 1 / (1 / shape(band.photos[1]) + 1 / shape(band.photos[2])) } as CSSProperties}>
                {band.photos.slice(1).map(tile)}
              </div>
            </>
          ) : band.photos.map(tile)}
        </div>
      ))}
    </div>
  );
}

/** Full-screen photos: arrow keys, swipe, and Back or Escape to close. */
export function PhotoViewer({ photos, by, index, onIndex, onClose }: {
  photos: Picture[]; by: string; index: number; onIndex: (index: number) => void; onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const touch = useRef<number | null>(null);
  const many = photos.length > 1;
  const go = (step: number) => onIndex((index + step + photos.length) % photos.length);
  useCloseOnBack(true, onClose);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    box.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, []);

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowRight' && many) go(1);
    else if (e.key === 'ArrowLeft' && many) go(-1);
    else if (e.key === 'Tab') {
      const buttons = [...box.current!.querySelectorAll('button')];
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      e.preventDefault();
      buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
    }
  }
  function onTouchEnd(e: TouchEvent) {
    const moved = touch.current === null ? 0 : e.changedTouches[0].clientX - touch.current;
    touch.current = null;
    if (many && Math.abs(moved) > 50) go(moved < 0 ? 1 : -1);
  }

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label={`Photos by ${by}`} tabIndex={-1} ref={box}
      onKeyDown={onKey} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onTouchStart={(e) => { touch.current = e.touches.length === 1 ? e.touches[0].clientX : null; }} onTouchEnd={onTouchEnd}>
      <img key={photos[index].url} src={photos[index].url} alt={`Photo ${index + 1} by ${by}`} />
      {many && <p className="viewer-count" aria-live="polite">{index + 1} of {photos.length}</p>}
      <button type="button" className="viewer-button close" aria-label="Close" onClick={onClose}><Icon d="M6 6l12 12M18 6L6 18" /></button>
      {many && <button type="button" className="viewer-button prev" aria-label="Previous photo" onClick={() => go(-1)}><Icon d="M15 5l-7 7 7 7" /></button>}
      {many && <button type="button" className="viewer-button next" aria-label="Next photo" onClick={() => go(1)}><Icon d="M9 5l7 7-7 7" /></button>}
    </div>
  );
}

const Icon = ({ d }: { d: string }) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
