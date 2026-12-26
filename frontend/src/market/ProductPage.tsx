/** One product: photos, details, and the enquiry that puts buyer and seller in touch. */
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Field, FormMessage, useSubmit } from '../components/Form';
import { Loading } from '../components/Layouts';
import { formatPhone, whatsappLink } from '../share/whatsapp';
import { categoryLabel, conditionLabel, enquiryText, rupees, type ListingDetail } from './listing';
import { Prices, PublicShell, TextArea } from './parts';
import { usePageTitle } from '../components/usePageTitle';

export function ProductPage() {
  const { productId } = useParams();
  const [item, setItem] = useState<ListingDetail | null>(null);
  const [problem, setProblem] = useState<'' | 'gone' | 'failed'>('');
  const [photo, setPhoto] = useState(0);
  const [attempt, setAttempt] = useState(0);
  usePageTitle(item ? `${item.title} | PickSnap Studio Products` : 'Studio Products | PickSnap');

  useEffect(() => {
    let current = true;
    setItem(null);
    setProblem('');
    setPhoto(0);
    api<ListingDetail>(`/products/${productId}`)
      .then((r) => { if (current) setItem(r); })
      .catch((err) => { if (current) setProblem(err instanceof ApiError && err.status === 404 ? 'gone' : 'failed'); });
    return () => { current = false; };
  }, [productId, attempt]);

  return (
    <PublicShell>
      <div className="home-wrap shop">
        <p className="crumbs"><Link to="/products">Studio Products</Link>{item && <> / <Link to={`/products?category=${item.category}`}>{categoryLabel(item.category)}</Link></>}</p>
        {!item && !problem && <Loading />}
        {problem === 'gone' && (
          <div className="empty">
            <h1>This product is not available</h1>
            <p>It may have been sold, rented out or taken down.</p>
            <Link className="button" to="/products">See other products</Link>
          </div>
        )}
        {problem === 'failed' && (
          <div className="empty">
            <h1>Could not load this product</h1>
            <p>Check your connection and try again.</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </div>
        )}
        {item && (
          <div className="product">
            <div className="product-photos">
              {item.photos[photo] && <img className="product-main" src={item.photos[photo].url} alt={`${item.title}, photo ${photo + 1} of ${item.photos.length}`} />}
              {item.photos.length > 1 && (
                <ul className="product-thumbs">
                  {item.photos.map((p, i) => (
                    <li key={p.id}>
                      <button type="button" aria-label={`Show photo ${i + 1}`} aria-pressed={i === photo} onClick={() => setPhoto(i)}>
                        <img src={p.thumb_url} alt="" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="product-info">
              <h1>{item.title}</h1>
              <Prices item={item} />
              {item.deposit !== null && <p className="muted">Refundable deposit for rent: {rupees(item.deposit)}</p>}
              <dl className="facts">
                <div><dt>Condition</dt><dd>{conditionLabel(item.condition)}</dd></div>
                <div><dt>City</dt><dd>{item.city}</dd></div>
                <div><dt>Seller</dt><dd>{item.seller.name} <span className="muted">({item.seller.kind === 'vendor' ? 'Vendor' : 'Photo studio'})</span></dd></div>
              </dl>
              <EnquiryForm item={item} />
            </div>
            {item.description && (
              <section className="product-about" aria-labelledby="about-title">
                <h2 id="about-title">About this product</h2>
                <p>{item.description}</p>
              </section>
            )}
          </div>
        )}
      </div>
    </PublicShell>
  );
}

function EnquiryForm({ item }: { item: ListingDetail }) {
  const { user } = useAuth();
  const [form, setForm] = useState({
    kind: (item.sale_price !== null ? 'buy' : 'rent') as 'buy' | 'rent',
    name: null as string | null, phone: '', message: '', from_date: '', to_date: '',
  });
  const [seller, setSeller] = useState<{ seller_name: string; seller_phone: string } | null>(null);
  const name = form.name ?? user?.full_name ?? ''; // filled in for people who are logged in
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const rent = form.kind === 'rent';
  const { busy, error, fields, onSubmit } = useSubmit(async () => {
    setSeller(await api(`/products/${item.id}/enquiries`, {
      method: 'POST',
      body: { ...form, name, from_date: rent ? form.from_date || null : null, to_date: rent ? form.to_date || null : null },
    }));
  });

  if (seller) {
    return (
      <div className="enquiry sent" role="status" ref={showSent}>
        <h2>Your enquiry is sent</h2>
        <p>{seller.seller_name} has your number and can message you. You can also message them now.</p>
        <a className="button whatsapp" target="_blank" rel="noopener noreferrer"
          href={whatsappLink(enquiryText(item, { ...form, name }, window.location.origin), seller.seller_phone)}>
          Message on WhatsApp
        </a>
        <p className="muted">{formatPhone(seller.seller_phone)}</p>
        <SafetyNote />
      </div>
    );
  }
  const today = new Date();
  const min = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return (
    <form className="enquiry" onSubmit={onSubmit} noValidate aria-labelledby="enquiry-title">
      <h2 id="enquiry-title">Contact the seller</h2>
      <FormMessage error={error} />
      {item.sale_price !== null && item.rent_per_day !== null && (
        <div className="tabs" role="group" aria-label="What would you like to do?">
          {(['buy', 'rent'] as const).map((k) => (
            <button key={k} type="button" aria-pressed={form.kind === k} className={form.kind === k ? 'tab active' : 'tab'} onClick={() => set('kind')(k)}>
              {k === 'buy' ? 'Buy' : 'Rent'}
            </button>
          ))}
        </div>
      )}
      {rent && (
        <div className="row">
          <Field label="From" name="from_date" type="date" required min={min} errors={fields} value={form.from_date} onChange={(e) => set('from_date')(e.target.value)} />
          <Field label="To" name="to_date" type="date" required min={form.from_date || min} errors={fields} value={form.to_date} onChange={(e) => set('to_date')(e.target.value)} />
        </div>
      )}
      <Field label="Your name" name="name" required autoComplete="name" maxLength={150} errors={fields} value={name}
        onChange={(e) => set('name')(e.target.value)} />
      <Field label="Your WhatsApp number" name="phone" type="tel" required autoComplete="tel" placeholder="98765 43210" errors={fields}
        hint="We share it with the seller so they can reply." value={form.phone} onChange={(e) => set('phone')(e.target.value)} />
      <TextArea label="Message (optional)" name="message" rows={3} maxLength={1000} errors={fields} value={form.message} onChange={set('message')} />
      <button type="submit" className="wide" disabled={busy}>{busy ? 'Sending…' : 'Send enquiry'}</button>
      <SafetyNote />
    </form>
  );
}

/** The long form just became a short message, so bring that message into view. */
const showSent = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'nearest' });

function SafetyNote() {
  return <p className="field-hint">You pay and collect directly with the seller. Check the product before you pay; PickSnap does not handle the payment.</p>;
}

export default ProductPage;
