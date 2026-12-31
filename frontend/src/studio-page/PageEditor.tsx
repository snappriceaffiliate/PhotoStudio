import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router';
import { api, apiUpload, ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { compressFile } from '../compression/compress';
import { useConfirm } from '../components/ConfirmDialog';
import { Field, FormMessage, useSubmit } from '../components/Form';
import { SettingsSection } from '../components/SettingsSection';
import { SkeletonPage } from '../components/Skeletons';
import { whatsappLink } from '../share/whatsapp';
import type { PagePhoto } from './PublicStudioPage';

interface EditorData {
  published: boolean;
  slug: string;
  url: string;
  about: string;
  services: string[];
  service_options: string[];
  areas: string;
  starting_price: number | null;
  photos: PagePhoto[];
  max_photos: number;
  has_phone: boolean;
}

const problem = (err: unknown) =>
  err instanceof ApiError ? Object.values(err.fields).flat().join(' ') || err.message
    : err instanceof Error && err.message ? err.message : 'Could not save that. Try again.';

/** Settings › Public page: the page couples see at /s/<address>. */
export function PageEditor() {
  const { user } = useAuth();
  const isOwner = user?.role === 'owner';
  const [page, setPage] = useState<EditorData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (isOwner) api<EditorData>('/studio/page').then(setPage).catch(() => setError('Could not load your page.'));
  }, [isOwner]);

  if (!isOwner) return <FormMessage error="Only the studio owner can change the public page." />;
  if (!page) return error ? <FormMessage error={error} /> : <SkeletonPage label="Loading your page…" side={false} />;
  return (
    <>
      <p className="muted settings-intro">A page to put in your Instagram bio and send to couples. Enquiries from it arrive in your Clients list. A live page is also listed under <Link to="/studios">Studios</Link> on PickSnap, and lets you post in the <Link to="/community">community</Link>.</p>
      <Publish page={page} studio={user!.studio?.name ?? ''} onChange={setPage} />
      <Photos page={page} onChange={setPage} />
      <Words page={page} onChange={setPage} />
    </>
  );
}

function Publish({ page, studio, onChange }: { page: EditorData; studio: string; onChange: (p: EditorData) => void }) {
  const confirm = useConfirm();
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  async function publish(published: boolean) {
    if (!published && !(await confirm({
      title: 'Take your page down?',
      message: 'Your link stops working until you publish again. Your photos and words stay saved.',
      confirmLabel: 'Take it down', cancelLabel: 'Keep it live',
    }))) return;
    setBusy(true);
    setError('');
    try {
      onChange(await api<EditorData>('/studio/page/published', { method: 'PUT', body: { published } }));
    } catch (err) {
      setError(problem(err));
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(page.url);
      setCopied(true);
    } catch {
      setError('Could not copy. Press and hold the link to copy it.');
    }
  }

  return (
    <section className={page.published ? 'panel page-status is-live' : 'panel page-status'} aria-labelledby="page-status-title">
      <div>
        <h2 id="page-status-title">{page.published ? 'Your page is live' : 'Your page is not live yet'}</h2>
        {page.published
          ? <p><a href={page.url} target="_blank" rel="noopener noreferrer">{page.url.replace(/^https?:\/\//, '')}</a></p>
          : <p className="muted">{page.photos.length ? 'Look at it first, then publish.' : 'Add at least one photo to publish it.'}</p>}
        {!page.has_phone && <p className="muted"><Link to="/settings/profile">Add your WhatsApp number</Link> so couples can also message or call you.</p>}
        <FormMessage error={error} />
      </div>
      <div className="actions">
        {page.published ? (
          <>
            <button type="button" onClick={copy}>{copied ? 'Link copied' : 'Copy link'}</button>
            <a className="button whatsapp" target="_blank" rel="noopener noreferrer"
              href={whatsappLink(`See our work and check your date with ${studio}:\n${page.url}`)}>Share on WhatsApp</a>
            <button type="button" className="link" disabled={busy} onClick={() => publish(false)}>Take it down</button>
          </>
        ) : (
          <>
            <button type="button" disabled={busy || !page.photos.length} onClick={() => publish(true)}>Publish page</button>
            <a className="button secondary" href={`/s/${page.slug}`} target="_blank" rel="noopener noreferrer">See the page</a>
          </>
        )}
      </div>
    </section>
  );
}

function Photos({ page, onChange }: { page: EditorData; onChange: (p: EditorData) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const { photos } = page;
  const room = page.max_photos - photos.length;

  async function run(call: () => Promise<EditorData>) {
    setError('');
    try {
      onChange(await call());
    } catch (err) {
      setError(problem(err));
    }
  }

  async function add(event: ChangeEvent<HTMLInputElement>) {
    const chosen = [...(event.target.files ?? [])];
    event.target.value = '';
    const files = chosen.slice(0, room);
    const problems = chosen.length > room ? [`Your page can show ${page.max_photos} photos, so only the first ${room} were added.`] : [];
    setError('');
    for (const [i, file] of files.entries()) {
      setProgress(`Adding photo ${i + 1} of ${files.length}…`);
      try {
        const { preview } = await compressFile(file, file.name, {}, 'hq');
        onChange(await apiUpload<EditorData>('/studio/page/photos', 'photo', preview.blob, 'photo.webp'));
      } catch (err) {
        problems.push(`${file.name}: ${problem(err)}`);
      }
    }
    setProgress('');
    setError(problems.join(' '));
  }

  const move = (from: number, to: number) => {
    const ids = photos.map((p) => p.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    return run(() => api<EditorData>('/studio/page/photos', { method: 'PUT', body: { ids } }));
  };

  return (
    <SettingsSection icon="image" title="Photos" description={`Your best ${page.max_photos} or fewer. The first photo is the cover, and is what people see when you share the link.`}>
      <FormMessage error={error} />
      {photos.length > 0 && (
        <ol className="page-photos">
          {photos.map((p, i) => (
            <li key={p.id}>
              <img src={p.url} alt={`Photo ${i + 1}`} />
              {i === 0 && <span className="page-cover-label">Cover</span>}
              <div className="page-photo-tools">
                <button type="button" className="secondary" disabled={!!progress || i === 0} aria-label={`Move photo ${i + 1} earlier`} onClick={() => move(i, i - 1)}>←</button>
                <button type="button" className="secondary" disabled={!!progress || i === photos.length - 1} aria-label={`Move photo ${i + 1} later`} onClick={() => move(i, i + 1)}>→</button>
                {i > 0 && <button type="button" className="link" disabled={!!progress} aria-label={`Make photo ${i + 1} the cover`} onClick={() => move(i, 0)}>Make cover</button>}
                <button type="button" className="link danger" disabled={!!progress} aria-label={`Remove photo ${i + 1}`}
                  onClick={() => run(() => api<EditorData>(`/studio/page/photos/${p.id}`, { method: 'DELETE' }))}>Remove</button>
              </div>
            </li>
          ))}
        </ol>
      )}
      <input ref={input} type="file" accept="image/jpeg" multiple hidden onChange={add} aria-label="Choose photos" />
      <div className="actions">
        <button type="button" disabled={!!progress || room <= 0} onClick={() => input.current?.click()}>{progress || 'Add photos'}</button>
        <span className="muted">{photos.length} of {page.max_photos}</span>
      </div>
      <p className="muted">JPG files. Use only photos your clients are happy for you to show in public.</p>
    </SettingsSection>
  );
}

function Words({ page, onChange }: { page: EditorData; onChange: (p: EditorData) => void }) {
  const [form, setForm] = useState({
    about: page.about, services: page.services, areas: page.areas, price: page.starting_price ? String(page.starting_price) : '', slug: page.slug,
  });
  const [saved, setSaved] = useState('');
  const change = (part: Partial<typeof form>) => { setSaved(''); setForm((f) => ({ ...f, ...part })); };
  const { busy, error, fields, onSubmit } = useSubmit(async () => {
    const price = form.price.replace(/[₹,\s]/g, '');
    const next = await api<EditorData>('/studio/page', {
      method: 'PATCH',
      body: { about: form.about, services: form.services, areas: form.areas, starting_price: price || null, slug: form.slug },
    });
    onChange(next);
    change({ slug: next.slug });
    setSaved('Page saved.');
  });
  const base = page.url.replace(/^https?:\/\//, '').slice(0, -page.slug.length);

  return (
    <SettingsSection split icon="studio" title="About your studio"
      description={<>Your name, WhatsApp number, city, website and Instagram come from <Link to="/settings/profile">Profile</Link>. Your street address stays private.</>}>
      <form onSubmit={onSubmit} noValidate>
        <div className="field">
          <label htmlFor="field-about">About you</label>
          <textarea id="field-about" name="about" className="text" rows={4} maxLength={1000} value={form.about}
            placeholder="Who you are, how you work, and what couples like about your photos." onChange={(e) => change({ about: e.target.value })} />
          {fields.about && <p className="field-error">{fields.about.join(' ')}</p>}
        </div>
        <fieldset className="plain-fieldset page-services">
          <legend>What you do</legend>
          {page.service_options.map((s) => (
            <label key={s} className="check">
              <input type="checkbox" checked={form.services.includes(s)}
                onChange={(e) => change({ services: e.target.checked ? [...form.services, s] : form.services.filter((x) => x !== s) })} />
              <span>{s}</span>
            </label>
          ))}
        </fieldset>
        <div className="row">
          <Field label="Cities you work in" name="areas" value={form.areas} maxLength={200} errors={fields}
            hint="For example: Chennai, Madurai and Kochi" onChange={(e) => change({ areas: e.target.value })} />
          <Field label="Packages start from (₹)" name="starting_price" inputMode="numeric" value={form.price} errors={fields}
            hint="Leave empty to hide it" onChange={(e) => change({ price: e.target.value })} />
        </div>
        <Field label="Page address" name="slug" value={form.slug} maxLength={60} autoCapitalize="none" spellCheck={false} errors={fields}
          hint={form.slug !== page.slug && page.published ? 'Links you already shared will stop working.' : `${base}${form.slug}`}
          onChange={(e) => change({ slug: e.target.value })} />
        <FormMessage error={error} success={saved} />
        <div className="actions"><button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save page'}</button></div>
      </form>
    </SettingsSection>
  );
}
