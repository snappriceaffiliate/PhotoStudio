/** Add or edit a product. Saving also uploads new photos and sends it for approval. */
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError, apiUpload } from '../api/client';
import { Field, FormMessage, useSubmit } from '../components/Form';
import { Loading } from '../components/Layouts';
import { NotFoundPanel } from '../components/StatusScreens';
import { CATEGORIES, CONDITIONS, MAX_PHOTOS, type MyListing } from './listing';
import { makeListingPhoto } from './listingPhoto';
import { SelectField, TextArea } from './parts';

const EMPTY = { title: '', category: '', condition: '', description: '', city: '', sale_price: '', rent_per_day: '', deposit: '' };
type Form = typeof EMPTY;

interface NewPhoto { key: number; blob: Blob; preview: string }

const money = (value: string) => {
  const digits = value.replace(/[₹,\s]/g, '');
  return digits === '' ? null : /^\d+$/.test(digits) ? Number(digits) : digits; // the server explains anything odd
};

export function ProductFormPage() {
  const { productId } = useParams();
  const [item, setItem] = useState<MyListing | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'failed'>('loading');
  const [city, setCity] = useState('');

  useEffect(() => {
    let current = true;
    setState('loading');
    setItem(null);
    (async () => {
      try {
        if (productId) {
          const found = await api<MyListing>(`/my-products/${productId}`);
          if (current) setItem(found);
        } else {
          // The studio's own city is almost always the right one.
          const profile = await api<{ city?: string }>('/studio/profile').catch(() => null);
          if (current) setCity(profile?.city ?? '');
        }
        if (current) setState('ready');
      } catch (err) {
        if (current) setState(err instanceof ApiError && err.status === 404 ? 'missing' : 'failed');
      }
    })();
    return () => { current = false; };
  }, [productId]);

  if (state === 'loading') return <Loading />;
  if (state === 'missing') return <NotFoundPanel title="Product not found" message="It may have been deleted." to="/my-products" label="Back to products" />;
  if (state === 'failed') return <FormMessage error="Could not load this product. Refresh to try again." />;
  return <ProductForm key={productId ?? 'new'} initial={item} city={city} />;
}

function ProductForm({ initial, city }: { initial: MyListing | null; city: string }) {
  const navigate = useNavigate();
  const [item, setItem] = useState(initial);
  const [form, setForm] = useState<Form>(initial
    ? {
        title: initial.title, category: initial.category, condition: initial.condition, description: initial.description, city: initial.city,
        sale_price: initial.sale_price?.toString() ?? '', rent_per_day: initial.rent_per_day?.toString() ?? '', deposit: initial.deposit?.toString() ?? '',
      }
    : { ...EMPTY, city });
  const [sell, setSell] = useState(initial ? initial.sale_price !== null : true);
  const [rent, setRent] = useState(initial ? initial.rent_per_day !== null : false);
  const [removed, setRemoved] = useState<string[]>([]);
  const [added, setAdded] = useState<NewPhoto[]>([]);
  const [photoError, setPhotoError] = useState('');
  const [reading, setReading] = useState(false);
  const nextKey = useRef(0);
  const previews = useRef<string[]>([]);
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const kept = (item?.photos ?? []).filter((p) => !removed.includes(p.id));
  const total = kept.length + added.length;
  const set = (key: keyof Form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function addFiles(files: File[]) {
    setPhotoError('');
    setReading(true);
    const room = MAX_PHOTOS - total;
    const problems: string[] = [];
    for (const file of files.slice(0, room)) {
      try {
        const blob = await makeListingPhoto(file);
        const preview = URL.createObjectURL(blob);
        previews.current.push(preview);
        setAdded((all) => [...all, { key: nextKey.current++, blob, preview }]);
      } catch (err) {
        problems.push(err instanceof Error ? err.message : `${file.name} could not be used.`);
      }
    }
    if (files.length > room) problems.push(`You can add up to ${MAX_PHOTOS} photos.`);
    setPhotoError(problems.join(' '));
    setReading(false);
  }

  const { busy, error, fields, onSubmit } = useSubmit(async () => {
    setPhotoError('');
    if (!sell && !rent) throw new ApiError(400, { detail: 'Choose whether it is for sale, for rent, or both.' });
    if (total === 0) {
      setPhotoError('Add at least one photo.');
      throw new ApiError(400, { detail: 'Add at least one photo of the product.' });
    }
    const missing: Record<string, string[]> = {};
    if (sell && !form.sale_price.trim()) missing.sale_price = ['Enter the selling price.'];
    if (rent && !form.rent_per_day.trim()) missing.rent_per_day = ['Enter the rent per day.'];
    if (!form.category) missing.category = ['Choose a category.'];
    if (!form.condition) missing.condition = ['Choose its condition.'];
    if (Object.keys(missing).length) throw new ApiError(400, missing);

    const body = {
      title: form.title, category: form.category, condition: form.condition, description: form.description, city: form.city,
      sale_price: sell ? money(form.sale_price) : null,
      rent_per_day: rent ? money(form.rent_per_day) : null,
      deposit: rent ? money(form.deposit) : null,
    };
    // Each step is remembered, so pressing Save again after a problem carries on, never duplicates.
    let current = item
      ? await api<MyListing>(`/my-products/${item.id}`, { method: 'PATCH', body })
      : await api<MyListing>('/my-products', { method: 'POST', body });
    setItem(current);
    const drop = async (id: string) => {
      current = await api<MyListing>(`/my-products/${current.id}/photos/${id}`, { method: 'DELETE' });
      setItem(current);
    };
    // A product always keeps one photo: when all old ones go, the last waits for a new one.
    const going = current.photos.filter((p) => removed.includes(p.id)).map((p) => p.id);
    const last = going.length === current.photos.length ? going.pop() : undefined;
    for (const id of going) await drop(id);
    for (const [i, photo] of added.entries()) {
      current = await apiUpload<MyListing>(`/my-products/${current.id}/photos`, 'photo', photo.blob, 'photo.webp').catch((err) => {
        if (err instanceof ApiError && err.fields.photo) throw new ApiError(err.status, { detail: err.fields.photo.join(' ') });
        throw err;
      });
      setItem(current);
      setAdded((all) => all.filter((p) => p.key !== photo.key));
      if (i === 0 && last) await drop(last);
    }
    if (current.status === 'draft' || current.status === 'rejected') {
      current = await api<MyListing>(`/my-products/${current.id}/status`, { method: 'POST', body: { action: 'submit' } });
    }
    navigate('/my-products', { state: { saved: current.status === 'pending' ? `${current.title} is saved and waiting for approval.` : `${current.title} is saved.` } });
  });

  const live = item?.status === 'live';
  return (
    <>
      <p className="crumbs"><Link to="/my-products">Products</Link></p>
      <div className="page-header"><h1>{initial ? 'Edit product' : 'Add a product'}</h1></div>
      {item?.status === 'rejected' && item.review_note && <p className="warning"><strong>Change needed:</strong> {item.review_note}</p>}
      <form className="product-form" onSubmit={onSubmit} noValidate>
        <section className="panel" aria-labelledby="photos-title">
          <h2 id="photos-title">Photos</h2>
          <p className="muted">Up to {MAX_PHOTOS}. The first one is the cover. Show any marks or damage.</p>
          <ul className="photo-picker">
            {kept.map((p, i) => (
              <li key={p.id}><img src={p.thumb_url} alt={`Photo ${i + 1}`} />
                <button type="button" aria-label={`Remove photo ${i + 1}`} disabled={busy} onClick={() => setRemoved((r) => [...r, p.id])}>✕</button></li>
            ))}
            {added.map((p, i) => (
              <li key={p.key}><img src={p.preview} alt={`Photo ${kept.length + i + 1}`} />
                <button type="button" aria-label={`Remove photo ${kept.length + i + 1}`} disabled={busy} onClick={() => setAdded((all) => all.filter((x) => x.key !== p.key))}>✕</button></li>
            ))}
            {total < MAX_PHOTOS && (
              <li>
                <label className="photo-add">
                  <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy || reading}
                    onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void addFiles(files); }} />
                  <span>{reading ? 'Preparing…' : 'Add photos'}</span>
                </label>
              </li>
            )}
          </ul>
          {photoError && <p className="field-error" role="alert">{photoError}</p>}
        </section>

        <section className="panel" aria-labelledby="details-title">
          <h2 id="details-title">Details</h2>
          <Field label="Product name" name="title" required maxLength={120} placeholder="Sony A7 IV body" errors={fields} value={form.title} onChange={(e) => set('title')(e.target.value)} />
          <div className="row">
            <SelectField label="Category" name="category" placeholder="Choose one" options={CATEGORIES} value={form.category} onChange={set('category')} errors={fields} />
            <SelectField label="Condition" name="condition" placeholder="Choose one" options={CONDITIONS} value={form.condition} onChange={set('condition')} errors={fields} />
            <Field label="City" name="city" required maxLength={100} placeholder="Chennai" errors={fields} value={form.city} onChange={(e) => set('city')(e.target.value)} />
          </div>
          <TextArea label="Description" name="description" maxLength={3000} errors={fields} value={form.description} onChange={set('description')}
            hint="Age, usage, what is included and any faults. Leave out phone numbers; buyers contact you through PickSnap." />
        </section>

        <section className="panel" aria-labelledby="price-title">
          <h2 id="price-title">Sell or rent</h2>
          <div className="offer-choice">
            <label className="check"><input type="checkbox" checked={sell} onChange={(e) => setSell(e.target.checked)} /> For sale</label>
            <label className="check"><input type="checkbox" checked={rent} onChange={(e) => setRent(e.target.checked)} /> For rent</label>
          </div>
          <div className="row">
            {sell && <Field label="Selling price (₹)" name="sale_price" inputMode="numeric" placeholder="145000" errors={fields} value={form.sale_price} onChange={(e) => set('sale_price')(e.target.value)} />}
            {rent && <Field label="Rent per day (₹)" name="rent_per_day" inputMode="numeric" placeholder="2500" errors={fields} value={form.rent_per_day} onChange={(e) => set('rent_per_day')(e.target.value)} />}
            {rent && <Field label="Refundable deposit (₹, optional)" name="deposit" inputMode="numeric" placeholder="20000" errors={fields} value={form.deposit} onChange={(e) => set('deposit')(e.target.value)} />}
          </div>
        </section>

        <FormMessage error={error} />
        <p className="muted">{live
          ? 'Price and city changes show at once. If you change the name, details or photos, we check the product again before buyers see it.'
          : 'We check every product before buyers see it.'}</p>
        <div className="actions">
          <button type="submit" disabled={busy || reading}>{busy ? 'Saving…' : live || item?.status === 'pending' || item?.status === 'paused' || item?.status === 'sold' ? 'Save changes' : 'Send for approval'}</button>
          <Link className="button secondary" to="/my-products">Cancel</Link>
        </div>
      </form>
    </>
  );
}
