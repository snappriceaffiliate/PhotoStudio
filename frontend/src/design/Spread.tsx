/** The open spread, drawn on a canvas, with its frames on top for selecting, moving and resizing. */
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { PhotoStore } from './photos';
import { artId, artOf, contextOf, drawPage, slotRect, visiblePart, type Picture } from './render';
import { ASPECT, type AlbumPage, type PlacedPhoto, type Slot } from './types';

function draw(canvas: HTMLCanvasElement | null, page: AlbumPage, width: number, store: PhotoStore, quality: 'thumb' | 'screen', edited?: Picture) {
  if (!canvas) return;
  if (page.edited) {
    canvas.width = width;
    canvas.height = Math.round(width / ASPECT);
    if (edited) contextOf(canvas).drawImage(edited, 0, 0, canvas.width, canvas.height);
    return;
  }
  drawPage(canvas, page, width, (id) => store.now(id, quality));
}

export function PageThumb({ page, store, edited }: { page: AlbumPage; store: PhotoStore; edited?: Picture }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  const drawn = useRef('');
  useEffect(() => {
    if (seen || !canvas.current) return;
    const watch = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setSeen(true); }, { rootMargin: '300px' });
    watch.observe(canvas.current);
    return () => watch.disconnect();
  }, [seen]);
  useEffect(() => {
    if (!seen) return;
    // Runs after every render (a photo may have arrived), but draws only when something changed.
    const missing = page.edited ? Number(!edited) : [...page.photos.map((p) => p.id), ...artOf(page).map(artId)].filter((id) => !store.now(id, 'thumb')).length;
    const key = `${missing}|${JSON.stringify(page)}`;
    if (key === drawn.current) return;
    drawn.current = key;
    draw(canvas.current, page, 360, store, 'thumb', edited);
  });
  return <canvas ref={canvas} width={360} height={120} aria-hidden="true" />;
}

interface Props {
  page: AlbumPage;
  store: PhotoStore;
  edited?: Picture;
  selected: number | null;
  framing: boolean;
  onSelect: (slot: number | null) => void;
  onPhoto: (slot: number, change: Partial<PlacedPhoto>, tag?: string) => void;
  onSlots: (slots: Slot[], tag?: string) => void;
}

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
/** Frames snap to the sheet's edges and centre, the fold, and other frames. */
export function snap(value: number, lines: number[], reach: number): number {
  const near = lines.reduce((best, line) => (Math.abs(line - value) < Math.abs(best - value) ? line : best), Infinity);
  return Math.abs(near - value) <= reach ? near : value;
}

let drags = 0;

export function Spread({ page, store, edited, selected, framing, onSelect, onPhoto, onSlots }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1200);
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(([entry]) => setWidth(clamp(Math.round(entry.contentRect.width * Math.min(2, window.devicePixelRatio || 1)), 300, 2000)));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  useEffect(() => { draw(canvas.current, page, width, store, 'screen', edited); });

  function drag(e: PointerEvent<HTMLElement>, i: number, corner: boolean) {
    if (e.button !== 0 || !box.current) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).focus();
    onSelect(i);
    const area = box.current.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    const tag = `drag${++drags}-`;
    const slot = page.slots[i], photo = page.photos[i];
    const picture = photo && store.now(photo.id, 'screen');
    const move = (m: globalThis.PointerEvent) => {
      const dx = (m.clientX - start.x) / area.width, dy = (m.clientY - start.y) / area.height;
      if (framing) onSlots(page.slots.map((s, n) => (n === i ? moved(slot, dx, dy, corner, page.slots.filter((_, k) => k !== i)) : s)), tag);
      else if (photo && picture) {
        const r = slotRect(slot, page.style, area.width);
        const part = visiblePart(photo, picture.width, picture.height, r);
        const limit = (centre: number, size: number) => clamp(centre, size / 2, 1 - size / 2);
        const shareX = part.w / picture.width, shareY = part.h / picture.height;
        onPhoto(i, {
          cx: limit(limit(photo.cx, shareX) - ((m.clientX - start.x) / r.w) * shareX, shareX),
          cy: limit(limit(photo.cy, shareY) - ((m.clientY - start.y) / r.h) * shareY, shareY),
        }, tag);
      }
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  function nudge(e: React.KeyboardEvent, i: number) {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!by) return;
    e.preventDefault();
    const [dx, dy] = by.map((v) => v * (e.shiftKey ? 0.02 : 0.004));
    if (framing) onSlots(page.slots.map((s, n) => (n === i ? moved(s, dx / ASPECT, dy, e.altKey, []) : s)), 'nudge');
    else if (page.photos[i]) onPhoto(i, { cx: clamp(page.photos[i].cx - dx, 0, 1), cy: clamp(page.photos[i].cy - dy, 0, 1) }, 'nudge');
  }

  return (
    <div className="spread" ref={box} onPointerDown={(e) => { if (e.target === e.currentTarget || e.target === canvas.current) onSelect(null); }}>
      <canvas ref={canvas} role="img" aria-label={`Album page with ${page.photos.length} photo${page.photos.length === 1 ? '' : 's'}`} />
      <span className="fold" aria-hidden="true" />
      {!page.edited && page.slots.map((s, i) => {
        const r = slotRect(s, page.style, 3000);
        return (
          <div key={i} className={`frame${selected === i ? ' selected' : ''}${page.photos[i] ? '' : ' empty'}${framing ? ' framing' : ''}`}
            style={{ left: `${r.x / 30}%`, top: `${r.y / 10}%`, width: `${r.w / 30}%`, height: `${r.h / 10}%` }}>
            <button aria-label={`Frame ${i + 1}${page.photos[i] ? '' : ', empty'}`} aria-pressed={selected === i}
              onPointerDown={(e) => drag(e, i, false)} onClick={() => onSelect(i)} onKeyDown={(e) => nudge(e, i)}>
              {!page.photos[i] && <span>Empty</span>}
            </button>
            {framing && <span className="corner" onPointerDown={(e) => drag(e, i, true)} aria-hidden="true" />}
          </div>
        );
      })}
    </div>
  );
}

const LEAST = 0.05;
export function moved(s: Slot, dx: number, dy: number, corner: boolean, others: Slot[]): Slot {
  const xs = [0, 0.5, 1, ...others.flatMap((o) => [o.x, o.x + o.w])];
  const ys = [0, 0.5, 1, ...others.flatMap((o) => [o.y, o.y + o.h])];
  const reach = others.length ? 0.012 : 0;
  if (corner) {
    return {
      ...s,
      w: clamp(snap(s.x + s.w + dx, xs, reach / ASPECT) - s.x, LEAST / ASPECT, 1 - s.x),
      h: clamp(snap(s.y + s.h + dy, ys, reach) - s.y, LEAST, 1 - s.y),
    };
  }
  const place = (at: number, size: number, lines: number[], r: number) => {
    const byStart = snap(at, lines, r), byEnd = snap(at + size, lines, r) - size;
    return clamp(byStart !== at ? byStart : byEnd, 0, 1 - size);
  };
  return { ...s, x: place(s.x + dx, s.w, xs, reach / ASPECT), y: place(s.y + dy, s.h, ys, reach) };
}
