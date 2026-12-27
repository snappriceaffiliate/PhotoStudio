/** Light and retouching: ready-made looks, fine adjustments, and the studio's saved looks. */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import { LOOKS, NEUTRAL, SLIDERS } from './look';
import type { PhotoStore } from './photos';
import { contextOf, drawPhoto, visiblePart } from './render';
import type { AlbumPage, Look, LookPreset, PlacedPhoto } from './types';

interface Props {
  page: AlbumPage; pages: AlbumPage[]; selected: number | null; store: PhotoStore; looks: LookPreset[];
  setPages: (pages: AlbumPage[], tag?: string) => void; onSaved: (look: LookPreset) => void; onDeleted: (look: LookPreset) => void;
}
type Scope = 'photo' | 'page' | 'album';

function Swatch({ photo, look, store }: { photo: PlacedPhoto; look: Look; store: PhotoStore }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const picture = store.now(photo.id, 'thumb');
  useEffect(() => {
    if (!canvas.current || !picture) return;
    const part = visiblePart({ cx: photo.cx, cy: photo.cy, zoom: 1 }, picture.width, picture.height, { w: 120, h: 90 });
    contextOf(canvas.current).drawImage(drawPhoto(picture, { ...photo, look }, part, 120, 90, 240), 0, 0);
  }, [picture, photo, look]);
  return <canvas ref={canvas} width={120} height={90} aria-hidden="true" />;
}

const same = (a: Look, b: Look) => SLIDERS.every(({ key }) => a[key] === b[key]);

export function LightPanel({ page, pages, selected, store, looks, setPages, onSaved, onDeleted }: Props) {
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const photo = selected !== null ? page.photos[selected] : undefined;
  const [wanted, setScope] = useState<Scope>(photo ? 'photo' : 'page');
  // Selecting a photo means working on that photo; otherwise it is the page or the whole album.
  const [last, setLast] = useState(selected);
  if (last !== selected) {
    setLast(selected);
    if (photo) setScope('photo');
  }
  const scope: Scope = wanted === 'photo' && !photo ? 'page' : wanted;
  const sample = photo ?? page.photos[0];
  if (page.edited && scope !== 'album') return <p className="panel-note">This page was finished in the photo editor. Open it there to change its light, or go back to the layout.</p>;
  if (!sample) return <p className="panel-note">Put a photo on this page first.</p>;
  const look = sample.look;

  function apply(change: (l: Look) => Look, tag?: string) {
    setPages(pages.map((p) => {
      if (scope !== 'album' && p.id !== page.id) return p;
      return { ...p, photos: p.photos.map((x, i) => (scope === 'photo' && i !== selected ? x : { ...x, look: change(x.look) })) };
    }), tag && `${tag}:${scope}:${page.id}:${selected}`);
  }
  async function saveLook(e: FormEvent) {
    e.preventDefault();
    setMessage('');
    try {
      onSaved(await api<LookPreset>('/design-looks', { method: 'POST', body: { name: name.trim(), data: look } }));
      setMessage(`${name.trim()} is saved for all your albums.`);
      setName('');
    } catch (err) { setMessage(err instanceof Error ? err.message : 'The preset could not be saved.'); }
  }
  async function remove(preset: LookPreset) {
    try {
      await api(`/design-looks/${preset.id}`, { method: 'DELETE' });
      onDeleted(preset);
    } catch { setMessage('The preset could not be deleted. Try again.'); }
  }

  return (
    <>
      <fieldset className="scope">
        <legend>Change</legend>
        {([['photo', 'This photo'], ['page', 'This page'], ['album', 'Whole album']] as const).map(([key, label]) => (
          <label key={key}><input type="radio" name="scope" checked={scope === key} disabled={key === 'photo' && !photo} onChange={() => setScope(key)} />{label}</label>
        ))}
      </fieldset>
      <h2>Presets</h2>
      <ul className="looks">
        {[...looks.map((l) => ({ l, own: true })), ...LOOKS.map((l) => ({ l, own: false }))].map(({ l, own }) => (
          <li key={l.id}>
            <button aria-pressed={same(l.data, look)} onClick={() => apply(() => ({ ...l.data }))}>
              <Swatch photo={sample} look={l.data} store={store} />
              <span>{l.name}</span>
            </button>
            {own && <button className="ghost remove" aria-label={`Delete preset ${l.name}`} onClick={() => void remove(l)}>×</button>}
          </li>
        ))}
      </ul>
      <h2>Adjust</h2>
      {SLIDERS.map(({ key, label, min }) => (
        <label key={key} className="panel-field slider">
          <span>{label}</span>
          <input type="range" min={min} max={100} value={look[key]} onChange={(e) => { const v = Number(e.target.value); apply((l) => ({ ...l, [key]: v }), key); }} />
          <output>{look[key]}</output>
        </label>
      ))}
      <div className="panel-row"><button className="ghost" onClick={() => apply(() => NEUTRAL)}>Reset</button></div>
      <h2>Save as your preset</h2>
      <form className="panel-row" onSubmit={(e) => void saveLook(e)}>
        <input aria-label="Preset name" placeholder="Preset name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <button className="gold" disabled={!name.trim()}>Save</button>
      </form>
      {message && <p className="panel-note" role="status">{message}</p>}
    </>
  );
}
