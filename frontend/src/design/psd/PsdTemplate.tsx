/** Turns PSD album pages into a template: the placeholders are found, the studio checks them once. */
import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { api } from '../../api/client';
import { reorder, useSort } from '../sort';
import { snap } from '../Spread';
import type { Layout, Template } from '../types';
import { buildPsd, inspectPsd } from './client';
import type { Built, Inspection, Piece } from './messages';
import { overlap, area, readingOrder, type Box } from './rules';

export const MAX_PSD_PAGES = 40;
const MAX_BYTES = 1.5 * 1024 ** 3;

/** The places that are on get their photos in this order. */
interface Place { key: number; id: number | null; box: Box; on: boolean }
interface Sheet { key: number; file: File; info: Inspection; places: Place[]; removed: Set<number> }

let keys = 0;
export const byName = (files: File[]) => [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
const templateName = (files: File[]) => (files[0]?.name ?? '').replace(/\.ps[db]$/i, '').replace(/[\s_-]*(page|sheet|pg)?[\s_-]*\d+$/i, '').trim().slice(0, 60);

async function put(url: string, picture: Blob, type = 'image/webp') {
  for (let attempt = 0; ; attempt++) {
    try {
      const answer = await fetch(url, { method: 'PUT', body: picture, headers: { 'Content-Type': type } });
      if (answer.ok) return;
      throw new Error();
    } catch {
      if (attempt === 2) throw new Error('A picture could not be uploaded. Check your connection, then save again.');
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
}

const round = (n: number) => Math.min(1, Math.max(0, Math.round(n * 1e5) / 1e5));
/** Uploads a page's pictures and returns its layout. */
export async function storePage({ slots, art, layers }: Built): Promise<Layout> {
  const pieces: Piece[] = [...art.map((a) => a.piece), ...slots.flatMap((s) => (s.mask ? [s.mask] : []))];
  const places = await api<{ name: string; full: string; screen: string; layers: string }[]>('/design-art', { method: 'POST', body: { count: pieces.length + (layers ? 1 : 0) } });
  const name = new Map(pieces.map((p, i) => [p, places[i].name]));
  for (let i = 0; i < pieces.length; i += 3) {
    await Promise.all(pieces.slice(i, i + 3).flatMap((p, n) => [put(places[i + n].full, p.full), put(places[i + n].screen, p.screen)]));
  }
  const kept = layers && places[pieces.length];
  if (kept) await put(kept.layers, layers, 'application/octet-stream');
  const at = ({ x, y, w, h }: Box) => ({ x: round(x), y: round(y), w: round(w), h: round(h) });
  return {
    slots: slots.map((s) => ({ ...at(s), z: s.z, ...(s.mask ? { mask: name.get(s.mask)! } : {}) })),
    art: art.map((a) => ({ ...at(a), z: a.z, name: name.get(a.piece)! })),
    ...(kept ? { layers: kept.name } : {}),
  };
}

export function PsdTemplate({ files, photos, onClose, onAdded }: { files: File[]; photos: number; onClose: () => void; onAdded: (template: Template) => void }) {
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [reading, setReading] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [name, setName] = useState(() => templateName(byName(files)));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    void (async () => {
      const wanted = byName(files);
      if (wanted.length > MAX_PSD_PAGES) setProblems([`A template can have up to ${MAX_PSD_PAGES} pages. Only the first ${MAX_PSD_PAGES} are used.`]);
      const list = wanted.slice(0, MAX_PSD_PAGES);
      for (const [i, file] of list.entries()) {
        setReading(`Reading ${file.name}, ${i + 1} of ${list.length}…`);
        try {
          if (file.size > MAX_BYTES) throw new Error('This file is over 1.5 GB. Save it smaller.');
          const info = await inspectPsd(file);
          if (!current) return;
          setSheets((all) => [...all, { key: keys++, file, info, places: readingOrder(info.places, info.width).map((p) => ({ ...p, key: keys++ })), removed: new Set(info.texts.filter((t) => !t.keep).map((t) => t.id)) }]);
        } catch (err) {
          if (!current) return;
          setProblems((all) => [...all, `${file.name}: ${err instanceof Error ? err.message : 'This file could not be read.'}`]);
        }
      }
      setReading('');
    })();
    return () => { current = false; };
  }, [files]);

  const at = Math.max(0, sheets.findIndex((s) => s.key === open));
  const sheet = sheets.at(at);
  const move = (from: number, to: number) => { setOpen(sheets[from].key); setSheets((all) => reorder(all, from, to)); };
  const drag = useSort(move, !!busy);
  const change = (part: Partial<Sheet>) => setSheets((all) => all.map((s, i) => (i === at ? { ...s, ...part } : s)));
  const usable = sheets.filter((s) => s.places.some((p) => p.on));
  const blank = sheets.length - usable.length;
  // Photos are counted through the whole template: page 2 goes on where page 1 stopped.
  const counts = sheets.map((s) => s.places.filter((p) => p.on).length);
  const before = counts.map((_, i) => counts.slice(0, i).reduce((a, b) => a + b, 0));
  const areas = counts.reduce((a, b) => a + b, 0);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const layouts: Layout[] = [];
      for (const [i, s] of usable.entries()) {
        setBusy(`Preparing page ${i + 1} of ${usable.length}…`);
        layouts.push(await storePage(await buildPsd(s.file, { places: s.places.filter((p) => p.on), removeTexts: [...s.removed] })));
      }
      setBusy('Saving…');
      const style = { background: '#ffffff', gap: 0, radius: 0, border: 0, border_color: '#ffffff' };
      onAdded(await api<Template>('/design-templates', { method: 'POST', body: { name: name.trim(), data: { style, layouts } } }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The template could not be saved.');
      setBusy('');
    }
  }

  return (
    <div className="template-picker psd-check" role="dialog" aria-modal="true" aria-labelledby="psd-title">
      <div className="picker-head">
        <div>
          <h1 id="psd-title">Add PSD template</h1>
          <p>Photos fill the gold areas in number order. Click an area to turn it off or on. Turned on, it gets the page’s last number.</p>
        </div>
        <form className="psd-save" onSubmit={(e) => void save(e)}>
          <input aria-label="Template name" placeholder="Template name" value={name} maxLength={60} disabled={!!busy} onChange={(e) => setName(e.target.value)} />
          <button className="gold" disabled={!!busy || !!reading || !usable.length || !name.trim()}>Save template</button>
        </form>
        <button className="ghost" onClick={onClose} disabled={!!busy}>Cancel</button>
      </div>
      {(reading || busy) && <p role="status">{busy || reading}</p>}
      {error && <p role="alert" className="album-error">{error}</p>}
      {problems.length > 0 && <ul className="psd-problems" aria-label="Files with a problem">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {blank > 0 && !reading && <p className="psd-note">{blank} page{blank === 1 ? ' has' : 's have'} no photo area and will be left out.</p>}
      {sheet && !reading && <p className="psd-note" role="status">{summary(areas, usable.length, photos)}</p>}
      {sheet && (
        <div className="psd-body">
          <nav aria-label="PSD pages">
            <p className="psd-note">Drag to change the page order.</p>
            <ol>
              {sheets.map((s, i) => (
                <li key={s.key} {...drag(i)}>
                  <button className="ghost" aria-current={i === at ? 'page' : undefined} onClick={() => setOpen(s.key)}>
                    <Small picture={s.info.preview} />
                    <strong>Page {i + 1}</strong>
                    <small>{range(before[i], counts[i])}</small>
                    <small>{s.file.name}</small>
                  </button>
                </li>
              ))}
            </ol>
            <div className="album-page-tools">
              <button className="ghost" aria-label="Move page up" disabled={!!busy || at === 0} onClick={() => move(at, at - 1)}>↑</button>
              <button className="ghost" aria-label="Move page down" disabled={!!busy || at >= sheets.length - 1} onClick={() => move(at, at + 1)}>↓</button>
            </div>
          </nav>
          <SheetCheck key={sheet.key} sheet={sheet} first={before[at]} locked={!!busy} onPlaces={(places) => change({ places })} />
          <div className="psd-side">
            <button className="ghost" disabled={!!busy} onClick={() => {
              const { width: w, height: h } = sheet.info;
              change({ places: [...sheet.places, { key: keys++, id: null, on: true, box: { x: w * 0.42, y: h * 0.25, w: h * 0.36, h: h * 0.5 } }] });
            }}>Add photo area</button>
            {sheet.info.notes.map((n) => <p key={n} className="psd-note">{n}</p>)}
            {sheet.info.texts.length > 0 && (
              <fieldset disabled={!!busy}>
                <legend>Text on this page</legend>
                <p className="psd-note">Untick names and dates from another wedding. Add new text later in the photo editor.</p>
                {sheet.info.texts.map((t) => (
                  <label key={t.id}><input type="checkbox" checked={!sheet.removed.has(t.id)} onChange={(e) => {
                    const removed = new Set(sheet.removed);
                    if (e.target.checked) removed.delete(t.id); else removed.add(t.id);
                    change({ removed });
                  }} /> {t.text}</label>
                ))}
              </fieldset>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const range = (before: number, n: number) => (n === 0 ? 'No photos' : n === 1 ? `Photo ${before + 1}` : `Photos ${before + 1} to ${before + n}`);
export function summary(areas: number, pages: number, photos: number): string {
  const has = `${areas} photo area${areas === 1 ? '' : 's'} on ${pages} page${pages === 1 ? '' : 's'}, and your album has ${photos} photo${photos === 1 ? '' : 's'}.`;
  if (!areas || photos === areas) return has;
  return `${has} ${photos > areas ? 'After the last page, the pages repeat from the first.' : 'Pages left without photos are not added.'}`;
}

function Small({ picture }: { picture: ImageBitmap }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const c = canvas.current; c?.getContext('2d')?.drawImage(picture, 0, 0, c.width, c.height); }, [picture]);
  return <canvas ref={canvas} width={320} height={Math.round((320 * picture.height) / picture.width)} aria-hidden="true" />;
}

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

function SheetCheck({ sheet, first, locked, onPlaces }: { sheet: Sheet; first: number; locked: boolean; onPlaces: (places: Place[]) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const { info, places } = sheet;
  const latest = useRef(places);
  useEffect(() => { latest.current = places; }, [places]);
  useEffect(() => { canvas.current?.getContext('2d')?.drawImage(info.preview, 0, 0); }, [info]);

  function drag(e: PointerEvent<HTMLElement>, i: number, corner: boolean) {
    if (locked || e.button !== 0 || !frame.current) return;
    e.preventDefault();
    e.stopPropagation();
    const scale = info.width / frame.current.getBoundingClientRect().width;
    const from = { x: e.clientX, y: e.clientY }, { box } = places[i], reach = info.height * 0.01;
    const move = (m: globalThis.PointerEvent) => {
      const dx = (m.clientX - from.x) * scale, dy = (m.clientY - from.y) * scale, least = info.height * 0.06;
      const xs = [0, info.width / 2, info.width], ys = [0, info.height / 2, info.height];
      const next = corner
        ? { ...box, w: clamp(snap(box.x + box.w + dx, xs, reach) - box.x, least, info.width - box.x), h: clamp(snap(box.y + box.h + dy, ys, reach) - box.y, least, info.height - box.y) }
        : { ...box, x: clamp(snap(box.x + dx, xs, reach), 0, info.width - box.w), y: clamp(snap(box.y + dy, ys, reach), 0, info.height - box.h) };
      onPlaces(latest.current.map((p, n) => (n === i ? { ...p, box: next } : p)));
    };
    const end = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
  }

  // Small areas lie above large ones, so every one can be clicked.
  const order = places.map((p, i) => ({ p, i })).sort((a, b) => area(b.p.box) - area(a.p.box));
  let number = first;
  const numbers = places.map((p) => (p.on ? ++number : 0));
  return (
    <div className="psd-sheet" ref={frame} style={{ aspectRatio: `${info.width} / ${info.height}` }}>
      <canvas ref={canvas} width={info.preview.width} height={info.preview.height} role="img" aria-label={`Preview of ${sheet.file.name}`} />
      {order.map(({ p, i }) => {
        const style = { left: `${(p.box.x / info.width) * 100}%`, top: `${(p.box.y / info.height) * 100}%`, width: `${(p.box.w / info.width) * 100}%`, height: `${(p.box.h / info.height) * 100}%` };
        const covered = places.some((other, n) => n !== i && other.on && overlap(other.box, p.box) > 0.9 * area(p.box));
        if (p.id === null) return (
          <div key={p.key} className="psd-place on own" style={style} onPointerDown={(e) => drag(e, i, false)}>
            <span>{numbers[i]}</span>
            <button aria-label={`Remove photo area ${numbers[i]}`} disabled={locked} onPointerDown={(e) => e.stopPropagation()} onClick={() => onPlaces(places.filter((_, n) => n !== i))}>×</button>
            <i onPointerDown={(e) => drag(e, i, true)} aria-hidden="true" />
          </div>
        );
        return (
          <button key={p.key} className={`psd-place${p.on ? ' on' : ''}${covered ? ' covered' : ''}`} style={style} aria-pressed={p.on} disabled={locked}
            aria-label={p.on ? `Photo area ${numbers[i]}` : `Not a photo area, ${i + 1}`} onClick={() => onPlaces(p.on ? places.map((x) => (x === p ? { ...x, on: false } : x)) : [...places.filter((x) => x !== p), { ...p, on: true }])}>
            {p.on && <span>{numbers[i]}</span>}
          </button>
        );
      })}
    </div>
  );
}
