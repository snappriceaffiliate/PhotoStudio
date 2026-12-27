/** Page layout and style, and saving them as the studio's own template. */
import { useMemo, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import { relayout } from './place';
import { TEMPLATES } from './templates';
import { ASPECT, type AlbumPage, type AlbumPhoto, type Slot, type Style, type Template } from './types';

interface Props {
  page: AlbumPage; pages: AlbumPage[]; photos: AlbumPhoto[]; templates: Template[]; framing: boolean; selected: number | null;
  setFraming: (on: boolean) => void; setSelected: (slot: number | null) => void;
  setPage: (page: AlbumPage, tag?: string) => void; setPages: (pages: AlbumPage[], tag?: string) => void;
  onSaved: (template: Template) => void;
}

const keyOf = (slots: Slot[]) => slots.map((s) => [s.x, s.y, s.w, s.h].map((v) => v.toFixed(3)).join()).sort().join('|');

const arrangementOf = (slots: Slot[]) => slots.map((s) => [s.x + s.w / 2, s.y + s.h / 2, s.w].map((v) => Math.round(v * 12)).join()).sort().join('|');

/** The album's own layouts first, then the built-in ones it does not have, so the saved
 * template can lay out any number of photos. */
export function templateFrom(page: AlbumPage, pages: AlbumPage[]): Template['data'] {
  const seen = new Map<string, Slot[]>();
  for (const p of [page, ...pages]) if (!p.edited) seen.set(keyOf(p.slots), p.slots);
  const counts = new Set([...seen.values()].map((s) => s.length));
  for (const { slots } of TEMPLATES[0].data.layouts) if (!counts.has(slots.length)) seen.set(keyOf(slots), slots);
  return { style: page.style, layouts: [...seen.values()].slice(0, 40).map((slots) => ({ slots })) };
}

export function LayoutPanel({ page, pages, photos, templates, framing, selected, setFraming, setSelected, setPage, setPages, onSaved }: Props) {
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const byId = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);
  const count = Math.max(1, page.photos.length);
  const options = useMemo(() => {
    // The same arrangement comes with several margins; the one closest to this page is offered.
    const seen = new Map<string, Slot[]>();
    const margin = (slots: Slot[]) => Math.min(...slots.map((s) => s.y));
    const far = (slots: Slot[]) => Math.abs(margin(slots) - margin(page.slots));
    for (const t of [...templates, ...TEMPLATES]) for (const { slots } of t.data.layouts) {
      if (slots.length !== count) continue;
      const key = arrangementOf(slots), known = seen.get(key);
      if (!known || far(slots) < far(known)) seen.set(key, slots);
    }
    return [...seen.values()].map((slots) => [keyOf(slots), slots] as const);
  }, [templates, count, page.slots]);
  const style = (change: Partial<Style>, tag?: string) => setPage({ ...page, style: { ...page.style, ...change } }, tag);
  if (page.edited) return <p className="panel-note">Go back to the layout to change this page's frames. Its edits from the photo editor are then removed.</p>;

  async function saveTemplate(e: FormEvent) {
    e.preventDefault();
    setMessage('');
    try {
      onSaved(await api<Template>('/design-templates', { method: 'POST', body: { name: name.trim(), data: templateFrom(page, pages) } }));
      setMessage(`Saved. Find ${name.trim()} under Templates in any album.`);
      setName('');
    } catch (err) { setMessage(err instanceof Error ? err.message : 'The template could not be saved.'); }
  }

  return (
    <>
      <h2>Page layout</h2>
      <ul className="layouts">
        {options.map(([key, slots]) => (
          <li key={key}>
            <button aria-label={`Layout with ${slots.length} frame${slots.length === 1 ? '' : 's'}`} aria-pressed={key === keyOf(page.slots)}
              onClick={() => { setPage(relayout(page, slots, byId)); setSelected(null); }}>
              <svg viewBox="0 0 90 30" aria-hidden="true">
                <rect width="90" height="30" className="sheet" />
                {slots.map((s, i) => <rect key={i} x={s.x * 90 + 0.7} y={s.y * 30 + 0.7} width={s.w * 90 - 1.4} height={s.h * 30 - 1.4} className="hole" />)}
              </svg>
            </button>
          </li>
        ))}
      </ul>
      <div className="panel-row">
        <button className={framing ? 'gold' : 'ghost'} aria-pressed={framing} onClick={() => setFraming(!framing)}>{framing ? 'Done with frames' : 'Move and resize frames'}</button>
      </div>
      {framing && (
        <div className="panel-row">
          <button className="ghost" disabled={page.slots.length >= 16} onClick={() => setPage({ ...page, slots: [...page.slots, { x: 0.4, y: 0.35, w: 0.3 / ASPECT * 1.5, h: 0.3 }] })}>Add frame</button>
          <button className="ghost" disabled={selected === null || page.slots.length < 2} onClick={() => {
            setPage({ ...page, slots: page.slots.filter((_, i) => i !== selected), photos: page.photos.filter((_, i) => i !== selected) });
            setSelected(null);
          }}>Delete frame</button>
        </div>
      )}

      <h2>Page style</h2>
      <label className="panel-field">Background <input type="color" value={page.style.background} onChange={(e) => style({ background: e.target.value }, 'background')} /></label>
      <label className="panel-field">Space between <input type="range" min={0} max={0.08} step={0.002} value={page.style.gap} onChange={(e) => style({ gap: Number(e.target.value) }, 'gap')} /></label>
      <label className="panel-field">Rounded corners <input type="range" min={0} max={0.1} step={0.005} value={page.style.radius} onChange={(e) => style({ radius: Number(e.target.value) }, 'radius')} /></label>
      <label className="panel-field">Frame line <input type="range" min={0} max={0.015} step={0.001} value={page.style.border} onChange={(e) => style({ border: Number(e.target.value) }, 'border')} /></label>
      {page.style.border > 0 && <label className="panel-field">Line colour <input type="color" value={page.style.border_color} onChange={(e) => style({ border_color: e.target.value }, 'line')} /></label>}
      <div className="panel-row"><button className="ghost" onClick={() => setPages(pages.map((p) => (p.edited ? p : { ...p, style: page.style })))}>Use this style on all pages</button></div>

      <h2>Save as your template</h2>
      <p className="panel-note">Keeps this page's style and the album's layouts, ready for the next wedding.</p>
      <form className="panel-row" onSubmit={(e) => void saveTemplate(e)}>
        <input aria-label="Template name" placeholder="Template name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <button className="gold" disabled={!name.trim()}>Save</button>
      </form>
      {message && <p className="panel-note" role="status">{message}</p>}
    </>
  );
}
