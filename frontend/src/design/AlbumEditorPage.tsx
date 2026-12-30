/** The album workspace: pages on the left, the open spread in the middle, settings on the right. */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type CSSProperties } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { api } from '../api/client';
import { isVendor } from '../auth/types';
import { useAuth } from '../auth/AuthContext';
import { useConfirm } from '../components/ConfirmDialog';
import { Loading } from '../components/Layouts';
import { usePageTitle } from '../components/usePageTitle';
import { finishedPage, saveEditedPage } from './finish';
import { FinishPanel } from './FinishPanel';
import { addFolder, folderJob, MAX_FOLDER_PHOTOS, originalsOf, readFolder, watchFolderJobs } from './folder';
import { LayoutPanel } from './LayoutPanel';
import { LightPanel } from './LightPanel';
import { LOOKS } from './look';
import { dropLayers, keptLayers, pageToPsd } from './photocraft';
import { fitsEditor, unpack } from './psd/layers';
import { PhotoEditor } from './PhotoEditor';
import { PhotoStore, picture } from './photos';
import { autoPlace, newPageId, placePhoto } from './place';
import { artId, artOf, type Picture } from './render';
import { reorder, useSort } from './sort';
import { PageThumb, Spread } from './Spread';
import { TemplatePicker } from './TemplatePicker';
import { ASPECT, EDIT_WIDTH, MAX_PAGES, SHEET, type AlbumPage, type Design, type LookPreset, type PlacedPhoto, type Template } from './types';
import './design.css';

/** Undo history. A drag or a slider makes many changes under one `tag`: they undo in one step. */
interface History { past: AlbumPage[][]; pages: AlbumPage[]; future: AlbumPage[][]; tag: string }
type Step = { type: 'load' | 'set'; pages: AlbumPage[]; tag?: string } | { type: 'undo' | 'redo' };
export function history(state: History, step: Step): History {
  switch (step.type) {
    case 'load': return { past: [], pages: step.pages, future: [], tag: '' };
    case 'set': {
      const same = !!step.tag && step.tag === state.tag;
      return { past: same ? state.past : [...state.past.slice(-79), state.pages], pages: step.pages, future: [], tag: step.tag ?? '' };
    }
    case 'undo': return state.past.length
      ? { past: state.past.slice(0, -1), pages: state.past.at(-1)!, future: [state.pages, ...state.future], tag: '' } : state;
    case 'redo': return state.future.length
      ? { past: [...state.past, state.pages], pages: state.future[0], future: state.future.slice(1), tag: '' } : state;
  }
}

type Tab = 'layout' | 'light' | 'finish';
const TABS: [Tab, string][] = [['layout', 'Layout'], ['light', 'Light'], ['finish', 'Share & print']];

export function AlbumEditorPage() {
  const { user, loading } = useAuth();
  const { designId = '' } = useParams();
  if (loading) return <Loading />;
  if (!user?.studio) return <Navigate to="/login" replace state={{ from: `/albums/${designId}` }} />;
  if (isVendor(user)) return <Navigate to="/my-products" replace />;
  return <Workspace key={designId} id={designId} studioName={user.studio.name} />;
}

/** What the folder upload is doing, once the album is open. */
export function folderStatus(job: ReturnType<typeof folderJob>): string {
  const p = job?.progress;
  if (!job || !p) return '';
  const failed = p.failures.length ? `${p.failures.length} could not be added: ${p.failures.slice(0, 3).map((f) => f.path).join(', ')}${p.failures.length > 3 ? '…' : ''}` : '';
  if (!job.running) return failed;
  const doing = p.phase === 'hq' ? `Saving clearer online copies, ${p.hqSent} of ${p.hqTotal}. Keep this tab open.` : p.phase === 'finishing' ? '' : `Adding photos, ${p.alreadyUploaded + p.sent} of ${p.total}…`;
  return [doing, failed].filter(Boolean).join(' ');
}

function Workspace({ id, studioName }: { id: string; studioName: string }) {
  const confirm = useConfirm();
  const [store] = useState(() => new PhotoStore());
  const [design, setDesign] = useState<Design | null>(null);
  const [error, setError] = useState('');
  const [{ pages, past, future }, dispatch] = useReducer(history, { past: [], pages: [], future: [], tag: '' });
  const [title, setTitle] = useState('');
  const [templates, setTemplates] = useState<Template[]>([]);
  const [looks, setLooks] = useState<LookPreset[]>([]);
  const [at, setAt] = useState(0);
  const [slot, setSlot] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>('layout');
  const [framing, setFraming] = useState(false);
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState<'saved' | 'saving' | 'waiting' | 'failed'>('saved');
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const edited = useRef(new Map<string, Picture | null>());
  const stored = useRef({ pages, title });
  usePageTitle(design ? `${design.title} | Album Design` : 'Album Design');

  useEffect(() => {
    let current = true;
    api<Design>(`/designs/${id}`).then((d) => {
      if (!current) return;
      store.setPhotos(d.photos);
      store.addArt(d.art_urls);
      dispatch({ type: 'load', pages: d.pages });
      stored.current = { pages: d.pages, title: d.title };
      setTitle(d.title);
      setDesign(d);
      setPicking(d.pages.length === 0 && d.photos.length > 0);
    }).catch(() => current && setError('This album could not be opened. It may have been deleted.'));
    api<Template[]>('/design-templates').then((t) => { if (!current) return; t.forEach((x) => store.addArt(x.art_urls)); setTemplates(t); }).catch(() => undefined);
    api<LookPreset[]>('/design-looks').then((l) => current && setLooks(l)).catch(() => undefined);
    return () => { current = false; };
  }, [id, store]);
  useEffect(() => store.subscribe(redraw), [store]);

  /* ---- Photos from a folder ---- */
  const folderInput = useRef<HTMLInputElement>(null);
  const job = folderJob(id);
  useEffect(() => watchFolderJobs(redraw), []);
  const loaded = !!design;
  useEffect(() => {
    if (!loaded || !job) return;
    let current = true;
    void job.ready.then(async () => {
      const fresh = await api<Design>(`/designs/${id}`);
      if (!current) return;
      store.setPhotos(fresh.photos);
      store.setOriginals(new Map([...store.originals, ...originalsOf(job, fresh.photos)]));
      setDesign((d) => d && { ...d, photos: fresh.photos });
      if (fresh.pages.length === 0 && stored.current.pages.length === 0) setPicking(fresh.photos.length > 0);
    }).catch((err) => { if (current) setError(err instanceof Error ? err.message : 'The photos could not be added.'); });
    return () => { current = false; };
  }, [loaded, job, id, store]);

  function addPhotos(list: FileList | null) {
    if (!list?.length || !design) return;
    const { files } = readFolder(list);
    if (!files.length) { setError('That folder has no JPG or RAW photos.'); return; }
    const known = new Set(design.photos.map((p) => p.relative_path));
    if (known.size + files.filter((f) => !known.has(f.path)).length > MAX_FOLDER_PHOTOS) { setError(`An album can hold up to ${MAX_FOLDER_PHOTOS} photos. Choose a folder with only the selected ones.`); return; }
    setError('');
    addFolder(id, design.event_id, files);
    redraw();
  }

  /* ---- Saving ---- */
  const writing = useRef(Promise.resolve());
  const save = useCallback((next: { pages: AlbumPage[]; title: string }) => {
    // One at a time, so an older version can never land after a newer one.
    const run = writing.current.then(async () => {
      if (stored.current.pages === next.pages && stored.current.title === next.title) return;
      setSaved('saving');
      await api(`/designs/${id}`, { method: 'PATCH', body: { pages: next.pages, title: next.title.trim() || 'Album' } });
      stored.current = next;
      setSaved('saved');
    });
    writing.current = run.catch((err) => {
      setSaved('failed');
      setError(err instanceof Error ? err.message : 'The album could not be saved.');
    });
    return run;
  }, [id]);
  useEffect(() => {
    if (!design || (stored.current.pages === pages && stored.current.title === title)) return;
    setSaved('waiting');
    const timer = setTimeout(() => void save({ pages, title }).then(() => setError(''), () => undefined), 900);
    return () => clearTimeout(timer);
  }, [design, pages, title, save]);
  useEffect(() => {
    if (saved === 'saved') return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [saved]);

  /* ---- Changes ---- */
  const index = Math.min(at, Math.max(0, pages.length - 1));
  const page: AlbumPage | undefined = pages[index];
  const setPages = useCallback((next: AlbumPage[], tag?: string) => dispatch({ type: 'set', pages: next, tag }), []);
  const setPage = useCallback((next: AlbumPage, tag?: string) => setPages(pages.map((p) => (p.id === next.id ? next : p)), tag && `${tag}:${next.id}`), [pages, setPages]);
  const setPhoto = useCallback((i: number, change: Partial<PlacedPhoto>, tag?: string) => {
    if (page) setPage({ ...page, photos: page.photos.map((p, n) => (n === i ? { ...p, ...change } : p)) }, tag && `${tag}${i}`);
  }, [page, setPage]);
  const go = (next: number) => { setAt(Math.max(0, Math.min(pages.length - 1, next))); setSlot(null); setFraming(false); };

  async function applyTemplate(template: Template, perPage: number) {
    if (pages.length && !(await confirm({
      title: `Use ${template.name} for the whole album?`, confirmLabel: 'Lay out again',
      message: 'All pages are laid out again. Your light settings are kept. Frames you moved and pages from the photo editor are replaced. You can undo this.',
    }))) return;
    const before = new Map(pages.flatMap((p) => p.photos).map((p) => [p.id, p.look]));
    setPages(autoPlace(design!.photos, template.data, (p) => before.get(p.id) ?? LOOKS[0].data, perPage));
    setPicking(false);
    setAt(0);
    setSlot(null);
  }

  const used = useMemo(() => new Set(pages.flatMap((p) => p.photos.map((x) => x.id))), [pages]);
  function putPhoto(photoId: string) {
    if (!page || page.edited || !design) return;
    const photo = design.photos.find((p) => p.id === photoId)!;
    const target = slot ?? (page.photos.length < page.slots.length ? page.photos.length : null);
    if (target === null) return;
    const placed = placePhoto(photo, page.photos[target]?.look ?? LOOKS[0].data);
    const photos = [...page.photos];
    // A photo already on this page trades places, so it does not appear twice.
    const here = photos.findIndex((p) => p.id === photoId);
    if (here >= 0 && target < photos.length) photos[here] = { ...placePhoto(design.photos.find((p) => p.id === photos[target].id)!, photos[target].look) };
    if (target < photos.length) photos[target] = here >= 0 ? { ...placed, look: page.photos[here].look } : placed;
    else if (here < 0) photos.push(placed);
    setPage({ ...page, photos });
    setSlot(Math.min(target, photos.length - 1));
  }

  function removePhoto(i: number) {
    if (!page) return;
    // Frames and photos are matched by position, so the empty frame moves to the end.
    const slots = [...page.slots.filter((_, n) => n !== i), page.slots[i]];
    setPage({ ...page, slots, photos: page.photos.filter((_, n) => n !== i) });
    setSlot(null);
  }

  function addPage() {
    const base = page ?? pages[0];
    const slots = [{ x: 0.0167, y: 0.05, w: 0.4666, h: 0.9 }, { x: 0.5167, y: 0.05, w: 0.4666, h: 0.9 }];
    const fresh: AlbumPage = { id: newPageId(), slots, photos: [], style: base.style };
    setPages([...pages.slice(0, index + 1), fresh, ...pages.slice(index + 1)]);
    go(index + 1);
    setAt(index + 1);
  }
  function movePage(from: number, to: number) {
    setPages(reorder(pages, from, to));
    go(to);
  }
  const drag = useSort(movePage);

  /* ---- The photo editor ---- */
  const editedPicture = useCallback((p: AlbumPage): Picture | undefined => {
    const name = p.edited?.name;
    if (!name || !design) return undefined;
    const known = edited.current.get(name);
    if (known === undefined && design.edited_urls[name]) {
      edited.current.set(name, null);
      picture(design.edited_urls[name]).then((x) => { edited.current.set(name, x); redraw(); }, () => undefined);
    }
    return known ?? undefined;
  }, [design]);

  /** The page at good print size if every original is connected, otherwise at the size the online copies support. */
  async function prepareDocument(onProgress: (text: string) => void): Promise<Blob> {
    const current = page!;
    if (current.edited) {
      const layers = await keptLayers(current.edited.name);
      if (layers) return layers;
      const { writePsd } = await import('ag-psd');
      const flat = await finishedPage(current, current.edited.width, store, design!.edited_urls[current.edited.name]);
      return new Blob([writePsd({ width: flat.width, height: flat.height, canvas: flat, children: [{ name: 'Edited page', canvas: flat }] }, { noBackground: true })]);
    }
    const pictures = new Map<string, Picture>();
    for (const [i, { id: photo }] of current.photos.entries()) {
      onProgress(`Loading photo ${i + 1} of ${current.photos.length}…`);
      pictures.set(photo, await store.load(photo, 'best'));
    }
    onProgress('Putting the page together…');
    for (const name of artOf(current)) pictures.set(artId(name), await store.load(artId(name), 'best'));
    const psd = current.layers && current.art?.length ? await unpack(await store.layers(current.layers)) : undefined;
    let width = current.photos.length && current.photos.every((p) => store.originals.has(p.id)) ? EDIT_WIDTH : SHEET.width * 150;
    if (psd) {
      const sheet = (width * width) / ASPECT, photos = current.slots.reduce((sum, s) => sum + s.w * s.h * 1.96, 0); // with 20% around each
      if (!fitsEditor(sheet, psd.tree.pixels * (width / psd.tree.width) ** 2 + photos * sheet)) width = SHEET.width * 150;
    }
    return pageToPsd(current, width, (x) => pictures.get(x), (x) => design!.photos.find((p) => p.id === x)?.filename ?? 'Photo', psd);
  }

  async function takeEdited(psd: Blob) {
    const current = page!;
    const result = await saveEditedPage(id, psd);
    edited.current.set(result.edited.name, await picture(result.url));
    setDesign((d) => d && { ...d, edited_urls: { ...d.edited_urls, [result.edited.name]: result.url } });
    const next = pages.map((p) => (p.id === current.id ? { ...p, edited: result.edited } : p));
    setPages(next, `edited:${current.id}`);
    await save({ pages: next, title });
    if (current.edited) void dropLayers(current.edited.name);
    if (!result.layersKept) setError('The page is saved, but this browser had no room for its layers. Next time it opens as one flat picture.');
  }

  useEffect(() => {
    if (editing || picking) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, textarea, select, [role="dialog"]')) return;
      const command = e.ctrlKey || e.metaKey;
      if (command && e.key.toLowerCase() === 'z') { e.preventDefault(); dispatch({ type: e.shiftKey ? 'redo' : 'undo' }); }
      else if (command && e.key.toLowerCase() === 'y') { e.preventDefault(); dispatch({ type: 'redo' }); }
      else if (command && e.key.toLowerCase() === 's') { e.preventDefault(); void save({ pages, title }).catch(() => undefined); }
      else if (e.key === 'Escape') setSlot(null);
      else if (e.key === 'PageDown') { e.preventDefault(); go(index + 1); }
      else if (e.key === 'PageUp') { e.preventDefault(); go(index - 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!design) {
    return error
      ? <div className="album-app centred"><p role="alert">{error}</p><Link to="/albums">Back to albums</Link></div>
      : <Loading label="Opening album" />;
  }

  const chosen = slot !== null ? page?.photos[slot] : undefined;
  return (
    <div className="album-app">
      <header className="album-bar">
        <Link to="/albums" aria-label="Back to albums">←</Link>
        <input aria-label="Album name" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        <span className="album-saved" role="status">
          {{ saved: 'Saved', saving: 'Saving…', waiting: 'Saving…', failed: 'Not saved' }[saved]}
        </span>
        <div className="album-bar-tools">
          <button className="ghost" onClick={() => dispatch({ type: 'undo' })} disabled={!past.length} title="Undo (Ctrl+Z)">Undo</button>
          <button className="ghost" onClick={() => dispatch({ type: 'redo' })} disabled={!future.length} title="Redo (Ctrl+Shift+Z)">Redo</button>
          <button className="ghost" onClick={() => setPicking(true)}>Templates</button>
          <button className="gold" onClick={() => setEditing(true)} disabled={!page}>Edit in photo editor</button>
        </div>
      </header>
      {error && <p className="album-error" role="alert">{error} <button className="ghost" onClick={() => setError('')}>Dismiss</button></p>}

      <div className="album-body">
        <nav className="album-pages" aria-label="Pages">
          <ol>
            {pages.map((p, i) => (
              <li key={p.id} {...drag(i)}>
                <button aria-current={i === index ? 'page' : undefined} aria-label={`Page ${i + 1}`} onClick={() => go(i)}>
                  <PageThumb page={p} store={store} edited={editedPicture(p)} />
                  <span>{i + 1}{p.edited && ' · edited'}</span>
                </button>
              </li>
            ))}
          </ol>
          {pages.length > 0 && (
            <div className="album-page-tools">
              <button className="ghost" onClick={addPage} disabled={pages.length >= MAX_PAGES}>Add page</button>
              <button className="ghost" aria-label="Move page up" disabled={index === 0} onClick={() => movePage(index, index - 1)}>↑</button>
              <button className="ghost" aria-label="Move page down" disabled={index >= pages.length - 1} onClick={() => movePage(index, index + 1)}>↓</button>
              <button className="ghost" aria-label="Delete page" disabled={pages.length < 2} onClick={() => { setPages(pages.filter((_, i) => i !== index)); setSlot(null); }}>Delete</button>
            </div>
          )}
        </nav>

        <main className="album-stage">
          {!page && <p className="album-hint album-empty">{job?.running ? 'Your photos are being added…' : design.photos.length ? 'Choose a template to lay out the album.' : 'No photos yet. Choose “Add photos” below.'}</p>}
          {page && (
            <>
              <Spread page={page} store={store} edited={editedPicture(page)} selected={slot} framing={framing}
                onSelect={setSlot} onPhoto={setPhoto} onSlots={(slots, tag) => setPage({ ...page, slots }, tag)} />
              <div className="album-under">
                {page.edited ? (
                  <>
                    <span>This page was finished in the photo editor.</span>
                    <button className="ghost" onClick={() => setPage({ ...page, edited: null })}>Go back to the layout</button>
                  </>
                ) : chosen && slot !== null ? (
                  <>
                    <label>Zoom <input type="range" min={1} max={4} step={0.01} value={chosen.zoom} onChange={(e) => setPhoto(slot, { zoom: Number(e.target.value) }, 'zoom')} /></label>
                    <span className="album-hint">Drag the photo to move it, or pick another below</span>
                    <button className="ghost" onClick={() => removePhoto(slot)}>Take off page</button>
                  </>
                ) : <span className="album-hint">{framing ? 'Drag a frame to move it, or its corner to resize it' : 'Select a photo to move, zoom or change it'}</span>}
              </div>
            </>
          )}
          <section className="album-strip" aria-label="Selected photos">
            <p>
              <span>{design.photos.length} selected photos · {design.photos.filter((p) => !used.has(p.id)).length} not placed</span>
              {design.from_folder && (
                <>
                  <input ref={folderInput} type="file" multiple hidden aria-label="Folder of photos to add" onChange={(e) => { addPhotos(e.target.files); e.target.value = ''; }} {...{ webkitdirectory: '' }} />
                  <button className="ghost" disabled={job?.running} onClick={() => folderInput.current?.click()}>Add photos</button>
                  <span role="status">{folderStatus(job)}</span>
                </>
              )}
            </p>
            <ul>
              {design.photos.map((p) => (
                <li key={p.id} className={used.has(p.id) ? 'used' : ''} style={{ '--ratio': (p.width ?? 3) / (p.height ?? 2) } as CSSProperties}>
                  <button onClick={() => putPhoto(p.id)} title={p.filename} aria-label={`${p.filename}${used.has(p.id) ? ', placed' : ', not placed'}`}
                    disabled={!page || !!page.edited}>
                    <img src={p.thumb_url} crossOrigin="anonymous" alt="" loading="lazy" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </main>

        <aside className="album-side">
          <div className="album-tabs" role="tablist" aria-label="Settings">
            {TABS.map(([key, label]) => <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>)}
          </div>
          <div className="album-panel" role="tabpanel" aria-label={TABS.find(([k]) => k === tab)![1]}>
            {page && tab === 'layout' && (
              <LayoutPanel page={page} pages={pages} photos={design.photos} templates={templates} framing={framing} selected={slot} setFraming={setFraming}
                setPage={setPage} setPages={setPages} setSelected={setSlot}
                onSaved={(t) => { store.addArt(t.art_urls); setTemplates((all) => [...all.filter((x) => x.id !== t.id), t]); }} store={store} />
            )}
            {page && tab === 'light' && (
              <LightPanel page={page} pages={pages} selected={slot} store={store} looks={looks} setPages={setPages}
                onSaved={(l) => setLooks((all) => [...all.filter((x) => x.id !== l.id), l])}
                onDeleted={(l) => setLooks((all) => all.filter((x) => x.id !== l.id))} />
            )}
            {tab === 'finish' && (
              <FinishPanel design={design} pages={pages} store={store} studioName={studioName} beforeShare={() => save({ pages, title })}
                onChange={(d) => setDesign((all) => all && { ...all, ...d })} />
            )}
          </div>
        </aside>
      </div>

      {picking && (
        <TemplatePicker photos={design.photos} store={store} templates={templates} canClose={pages.length > 0} onClose={() => setPicking(false)}
          onAdded={(t) => { store.addArt(t.art_urls); setTemplates((all) => [...all.filter((x) => x.id !== t.id), t]); }}
          onUse={(t, n) => void applyTemplate(t, n)} onDeleted={(t) => setTemplates((all) => all.filter((x) => x.id !== t.id))} />
      )}
      {editing && page && (
        <PhotoEditor title={`Page ${index + 1}`} prepare={prepareDocument} onSave={takeEdited} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}

export default AlbumEditorPage;
