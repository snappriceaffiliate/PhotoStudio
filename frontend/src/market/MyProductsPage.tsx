/** The seller's side: their products with approval status, and enquiries from buyers. */
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { isVendor } from '../auth/types';
import { GetStarted, vendorSteps, type VendorStart } from '../components/GetStarted';
import { PhotosIcon } from '../components/Brand';
import { useConfirm } from '../components/ConfirmDialog';
import { FormMessage } from '../components/Form';
import { SkeletonRows } from '../components/Skeletons';
import { formatPhone, whatsappLink } from '../share/whatsapp';
import { dayLabel, STATUS_LABELS, type Enquiry, type ListingStatus, type MyListing } from './listing';
import { Prices } from './parts';

/** Reuses the colours of the event status chips. */
const CHIP: Record<ListingStatus, string> = {
  draft: '', pending: 'status-shared', live: 'status-submitted', rejected: 'status-attention', paused: '', sold: '',
};

export function MyProductsPage() {
  const [params, setParams] = useSearchParams();
  const showEnquiries = params.get('tab') === 'enquiries';
  const vendor = isVendor(useAuth().user);
  const [start, setStart] = useState<VendorStart | null>(null);
  // Vendors have no Home, so their first steps are shown here.
  useEffect(() => {
    if (vendor) api<{ start: VendorStart | null }>('/studio/home').then((r) => setStart(r.start)).catch(() => undefined);
  }, [vendor]);
  return (
    <>
      <div className="page-header">
        <h1>Products</h1>
        <div className="actions">
          <Link className="button secondary" to="/products">Browse products</Link>
          <Link className="button" to="/my-products/new">Add product</Link>
        </div>
      </div>
      {start && !showEnquiries && <GetStarted steps={vendorSteps(start)} watch="/products" onHide={() => setStart(null)} />}
      <div className="tabs filter-tabs" role="tablist" aria-label="Products">
        <button role="tab" aria-selected={!showEnquiries} className={showEnquiries ? 'tab' : 'tab active'} onClick={() => setParams({}, { replace: true })}>My products</button>
        <button role="tab" aria-selected={showEnquiries} className={showEnquiries ? 'tab active' : 'tab'} onClick={() => setParams({ tab: 'enquiries' }, { replace: true })}>Enquiries</button>
      </div>
      {showEnquiries ? <Enquiries /> : <Listings guided={!!start} />}
    </>
  );
}

/** `guided`: the Get started list above already says how to begin. */
function Listings({ guided }: { guided: boolean }) {
  const confirm = useConfirm();
  const location = useLocation();
  const [items, setItems] = useState<MyListing[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => {
    setError('');
    api<MyListing[]>('/my-products').then(setItems).catch(() => setError('Could not load your products. Refresh to try again.'));
  }, []);
  useEffect(load, [load]);

  async function run(item: MyListing, action: () => Promise<MyListing | null>) {
    setBusy(item.id);
    setError('');
    try {
      const next = await action();
      setItems((all) => all && (next ? all.map((x) => (x.id === item.id ? next : x)) : all.filter((x) => x.id !== item.id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy('');
    }
  }
  const act = (item: MyListing, action: string) =>
    run(item, () => api<MyListing>(`/my-products/${item.id}/status`, { method: 'POST', body: { action } }));

  async function remove(item: MyListing) {
    const ok = await confirm({
      title: `Delete ${item.title}?`,
      message: item.enquiry_count > 0
        ? 'Its photos and enquiries are deleted too. This cannot be undone.'
        : 'Its photos are deleted too. This cannot be undone.',
      confirmLabel: 'Delete product',
      danger: true,
    });
    if (ok) await run(item, async () => { await api(`/my-products/${item.id}`, { method: 'DELETE' }); return null; });
  }

  const saved = (location.state as { saved?: string } | null)?.saved;
  return (
    <>
      <FormMessage error={error} success={error ? undefined : saved} />
      {!items && !error && <SkeletonRows label="Loading your products…" />}
      {items?.length === 0 && !guided && (
        <div className="empty">
          <PhotosIcon />
          <h2>List your first product</h2>
          <p>Sell equipment you no longer use, or rent it out between weddings.</p>
          <Link className="button" to="/my-products/new">Add product</Link>
        </div>
      )}
      {items && items.length > 0 && (
        <ul className="my-products">
          {items.map((item) => (
            <li key={item.id} className="panel my-product" aria-busy={busy === item.id}>
              <div className="my-product-photo">{item.cover_url ? <img src={item.cover_url} alt="" /> : <PhotosIcon size={28} />}</div>
              <div className="my-product-body">
                <h2><Link to={`/my-products/${item.id}`}>{item.title}</Link> <span className={`status ${CHIP[item.status]}`}>{STATUS_LABELS[item.status]}</span></h2>
                <Prices item={item} />
                {item.status === 'pending' && <p className="muted">We are checking it. You will get an email when it is live.</p>}
                {item.status === 'draft' && <p className="muted">Buyers cannot see this yet. Open it to finish and send it for approval.</p>}
                {item.status === 'rejected' && <p className="warning">{item.review_note || 'This needs a change before it can go live.'}</p>}
                <div className="row-actions">
                  <Link to={`/my-products/${item.id}`}>Edit</Link>
                  {item.status === 'live' && <Link to={`/products/${item.id}`}>View</Link>}
                  {item.status === 'live' && <button className="link" disabled={busy === item.id} onClick={() => act(item, 'pause')}>Pause</button>}
                  {(item.status === 'live' || item.status === 'paused') && item.sale_price !== null && (
                    <button className="link" disabled={busy === item.id} onClick={() => act(item, 'sold')}>Mark as sold</button>
                  )}
                  {(item.status === 'paused' || item.status === 'sold') && <button className="link" disabled={busy === item.id} onClick={() => act(item, 'resume')}>Make live again</button>}
                  <button className="link danger" disabled={busy === item.id} onClick={() => remove(item)} aria-label={`Delete ${item.title}`}>Delete</button>
                </div>
              </div>
              {item.enquiry_count > 0 && (
                <Link className="my-product-count" to="/my-products?tab=enquiries"><strong>{item.enquiry_count}</strong> {item.enquiry_count === 1 ? 'enquiry' : 'enquiries'}</Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Enquiries() {
  const [items, setItems] = useState<Enquiry[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Enquiry[]>('/my-products/enquiries').then(setItems).catch(() => setError('Could not load your enquiries. Refresh to try again.'));
  }, []);
  if (error) return <FormMessage error={error} />;
  if (!items) return <SkeletonRows label="Loading enquiries…" />;
  if (items.length === 0) {
    return <div className="empty"><h2>No enquiries yet</h2><p>When someone wants to buy or rent a product, their name and number appear here and in your email.</p></div>;
  }
  return (
    <ul className="my-products">
      {items.map((e) => (
        <li key={e.id} className="panel enquiry-row">
          <div>
            <h2>{e.name} <span className="muted">wants to {e.kind}</span> {e.listing_title}</h2>
            <p className="muted">
              {formatPhone(e.phone)} · {new Date(e.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
              {e.from_date && e.to_date && <> · {dayLabel(e.from_date)} to {dayLabel(e.to_date)}</>}
            </p>
            {e.message && <p className="enquiry-message">{e.message}</p>}
          </div>
          <a className="button whatsapp" target="_blank" rel="noopener noreferrer"
            href={whatsappLink(`Hello ${e.name}, thank you for your enquiry about *${e.listing_title}* on PickSnap.`, e.phone)}>
            Reply on WhatsApp
          </a>
        </li>
      ))}
    </ul>
  );
}
