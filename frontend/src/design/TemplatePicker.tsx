/** Every template shown with the studio's own photos. Choosing one lays out the whole album. */
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { useConfirm } from '../components/ConfirmDialog';
import { LOOKS } from './look';
import type { PhotoStore } from './photos';
import { autoPlace } from './place';
import { PageThumb } from './Spread';
import { TEMPLATES } from './templates';
import type { AlbumPhoto, Template } from './types';

interface Props {
  photos: AlbumPhoto[]; store: PhotoStore; templates: Template[]; canClose: boolean;
  onUse: (template: Template, perPage: number) => void; onClose: () => void; onDeleted: (template: Template) => void;
}

export function TemplatePicker({ photos, store, templates, canClose, onUse, onClose, onDeleted }: Props) {
  const confirm = useConfirm();
  const [perPage, setPerPage] = useState(3);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!canClose) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canClose, onClose]);
  const all = useMemo(() => [...templates.map((t) => ({ t, own: true })), ...TEMPLATES.map((t) => ({ t, own: false }))]
    .map((x) => ({ ...x, pages: autoPlace(photos, x.t.data, LOOKS[0].data, perPage) })), [photos, templates, perPage]);

  async function remove(template: Template) {
    if (!(await confirm({ title: `Delete ${template.name}?`, message: 'Albums already made with it do not change.', confirmLabel: 'Delete', danger: true }))) return;
    try {
      await api(`/design-templates/${template.id}`, { method: 'DELETE' });
      onDeleted(template);
    } catch { setError('The template could not be deleted. Try again.'); }
  }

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
