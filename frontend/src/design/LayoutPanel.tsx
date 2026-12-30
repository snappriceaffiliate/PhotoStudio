/** Page layout and style, and saving them as the studio's own template. */
import { useMemo, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import { relayout } from './place';
import type { PhotoStore } from './photos';
import { TEMPLATES } from './templates';
import { ASPECT, type AlbumPage, type AlbumPhoto, type Layout, type Slot, type Style, type Template } from './types';

interface Props {
  store: PhotoStore; page: AlbumPage; pages: AlbumPage[]; photos: AlbumPhoto[]; templates: Template[]; framing: boolean; selected: number | null;
  setFraming: (on: boolean) => void; setSelected: (slot: number | null) => void;
  setPage: (page: AlbumPage, tag?: string) => void; setPages: (pages: AlbumPage[], tag?: string) => void;
  onSaved: (template: Template) => void;
}

const keyOf = (slots: Slot[]) => slots.map((s) => [s.x, s.y, s.w, s.h].map((v) => v.toFixed(3)).join()).sort().join('|');

/** A PSD page is known by its background. */
const idOf = (l: Layout) => l.art?.[0]?.name ?? keyOf(l.slots);

const arrangementOf = (slots: Slot[]) => slots.map((s) => [s.x + s.w / 2, s.y + s.h / 2, s.w].map((v) => Math.round(v * 12)).join()).sort().join('|');

/** The album's own layouts first, then the built-in ones it does not have, so the saved
 * template can lay out any number of photos. */
export function templateFrom(page: AlbumPage, pages: AlbumPage[]): Template['data'] {
  const seen = new Map<string, Layout>();
  for (const p of [page, ...pages]) if (!p.edited) seen.set(idOf(p) + keyOf(p.slots), { slots: p.slots, ...(p.art?.length ? { art: p.art, layers: p.layers } : {}) });
  const counts = new Set([...seen.values()].map((l) => l.slots.length));
  // PSD pages stay among themselves: a plain page would look out of place.
  if (![...seen.values()].some((l) => l.art)) for (const { slots } of TEMPLATES[0].data.layouts) if (!counts.has(slots.length)) seen.set(keyOf(slots), { slots });
  return { style: page.style, layouts: [...seen.values()].slice(0, 40) };
}

export function LayoutPanel({ store, page, pages, photos, templates, framing, selected, setFraming, setSelected, setPage, setPages, onSaved }: Props) {
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const byId = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);
  const count = Math.max(1, page.photos.length);
  const options = useMemo(() => {
    // The same arrangement comes with several margins; the one closest to this page is offered.
    const seen = new Map<string, Layout>();
    const margin = (slots: Slot[]) => Math.min(...slots.map((s) => s.y));
    const far = (slots: Slot[]) => Math.abs(margin(slots) - margin(page.slots));
    for (const t of [...templates, ...TEMPLATES]) for (const layout of t.data.layouts) {
      const { slots } = layout;
      if (slots.length !== count) continue;
      const key = layout.art?.length ? idOf(layout) : arrangementOf(slots), known = seen.get(key);
      if (!known || far(slots) < far(known.slots)) seen.set(key, layout);
    }
    return [...seen.values()].map((layout) => [idOf(layout), layout] as const);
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
        {options.map(([key, layout]) => {
          const { slots, art } = layout;
          return (
          <li key={key}>
            <button aria-label={`${art?.length ? 'PSD page' : 'Layout'} with ${slots.length} frame${slots.length === 1 ? '' : 's'}`} aria-pressed={key === idOf(page)}
              onClick={() => { setPage(relayout(page, layout, byId)); setSelected(null); }}>
              <svg viewBox="0 0 90 30" aria-hidden="true">
                <rect width="90" height="30" className="sheet" />
                {art?.length && store.artUrl(art[0].name) ? <image href={store.artUrl(art[0].name)} width="90" height="30" preserveAspectRatio="none" /> : null}
                {slots.map((s, i) => <rect key={i} x={s.x * 90 + 0.7} y={s.y * 30 + 0.7} width={s.w * 90 - 1.4} height={s.h * 30 - 1.4} className="hole" />)}
              </svg>
            </button>
          </li>
          );
        })}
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
      {page.art?.length ? (
        <>
          <p className="panel-note">This page's background and decorations come from your PSD template.{!page.layers && ' Its layers are not stored: to edit them in the photo editor, add the PSD again under Templates and choose it for this album.'}</p>
          <div className="panel-row"><button className="ghost" onClick={() => setPage({ ...page, art: undefined, layers: undefined, slots: page.slots.map(({ x, y, w, h }) => ({ x, y, w, h })) })}>Use a plain page instead</button></div>
        </>
      ) : <>
      <label className="panel-field">Background <input type="color" value={page.style.background} onChange={(e) => style({ background: e.target.value }, 'background')} /></label>
      <label className="panel-field">Space between <input type="range" min={0} max={0.08} step={0.002} value={page.style.gap} onChange={(e) => style({ gap: Number(e.target.value) }, 'gap')} /></label>
      <label className="panel-field">Rounded corners <input type="range" min={0} max={0.1} step={0.005} value={page.style.radius} onChange={(e) => style({ radius: Number(e.target.value) }, 'radius')} /></label>
      <label className="panel-field">Frame line <input type="range" min={0} max={0.015} step={0.001} value={page.style.border} onChange={(e) => style({ border: Number(e.target.value) }, 'border')} /></label>
      {page.style.border > 0 && <label className="panel-field">Line colour <input type="color" value={page.style.border_color} onChange={(e) => style({ border_color: e.target.value }, 'line')} /></label>}
      <div className="panel-row"><button className="ghost" onClick={() => setPages(pages.map((p) => (p.edited ? p : { ...p, style: page.style })))}>Use this style on all pages</button></div>
      </>}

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
