/** Every template shown with the studio's own photos. Choosing one lays out the whole album. */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import { useConfirm } from '../components/ConfirmDialog';
import { LOOKS } from './look';
import type { PhotoStore } from './photos';
import { autoPlace } from './place';
import { PageThumb } from './Spread';
import { TEMPLATES } from './templates';
import type { AlbumPhoto, Template } from './types';

const PsdTemplate = lazy(() => import('./psd/PsdTemplate').then((m) => ({ default: m.PsdTemplate })));

interface Props {
  photos: AlbumPhoto[]; store: PhotoStore; templates: Template[]; canClose: boolean;
  onUse: (template: Template, perPage: number) => void; onClose: () => void; onDeleted: (template: Template) => void; onAdded: (template: Template) => void;
}

export function TemplatePicker({ photos, store, templates, canClose, onUse, onClose, onDeleted, onAdded }: Props) {
  const confirm = useConfirm();
  const [perPage, setPerPage] = useState(3);
  const [error, setError] = useState('');
  const [psds, setPsds] = useState<File[] | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!canClose || psds) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canClose, onClose, psds]);
  const all = useMemo(() => [...templates.map((t) => ({ t, own: true })), ...TEMPLATES.map((t) => ({ t, own: false }))]
    .map((x) => ({ ...x, pages: autoPlace(photos, x.t.data, LOOKS[0].data, perPage) })), [photos, templates, perPage]);

  async function remove(template: Template) {
    if (!(await confirm({ title: `Delete ${template.name}?`, message: 'Albums already made with it do not change.', confirmLabel: 'Delete', danger: true }))) return;
    try {
      await api(`/design-templates/${template.id}`, { method: 'DELETE' });
      onDeleted(template);
    } catch { setError('The template could not be deleted. Try again.'); }
  }

  if (psds) return <Suspense><PsdTemplate files={psds} photos={photos.length} onClose={() => setPsds(null)} onAdded={(t) => { onAdded(t); setPsds(null); }} /></Suspense>;
  return (
    <div className="template-picker" role="dialog" aria-modal="true" aria-labelledby="picker-title">
      <div className="picker-head">
        <div>
          <h1 id="picker-title">Choose a template</h1>
          <p>The {photos.length} selected photos are placed for you. You can change everything after.</p>
        </div>
        <label>Photos on a page
          <select value={perPage} onChange={(e) => setPerPage(Number(e.target.value))}>
            <option value={2}>Few (about 2)</option><option value={3}>Balanced (about 3)</option><option value={5}>Many (about 5)</option>
          </select>
        </label>
        <input ref={input} type="file" multiple hidden accept=".psd,.psb" aria-label="PSD album pages" onChange={(e) => { if (e.target.files?.length) setPsds([...e.target.files]); e.target.value = ''; }} />
        <button className="ghost" onClick={() => input.current?.click()}>Add PSD template</button>
        {canClose && <button className="ghost" onClick={onClose}>Close</button>}
      </div>
      {error && <p role="alert" className="album-error">{error}</p>}
      <ul>
        {all.map(({ t, own, pages }) => (
          <li key={t.id}>
            <button className="template" onClick={() => onUse(t, perPage)} aria-label={`Use ${t.name}`}>
              {pages.slice(0, 3).map((p, i) => <PageThumb key={i} page={p} store={store} />)}
              <strong>{t.name}</strong>
              <span>{own ? 'Your template' : t.note} · {pages.length} page{pages.length === 1 ? '' : 's'}</span>
            </button>
            {own && <button className="ghost" onClick={() => void remove(t)} aria-label={`Delete ${t.name}`}>Delete</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}
