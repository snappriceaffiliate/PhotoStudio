/** Studio Products: search and browse everything for sale or rent. Filters live in the address. */
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api/client';
import { PhotosIcon } from '../components/Brand';
import { SkeletonCards } from '../components/Skeletons';
import { CATEGORIES, type ListingPage } from './listing';
import { ProductCard, PublicShell } from './parts';
import { ServiceVideos } from '../components/ServiceVideos';
import { usePageTitle } from '../components/usePageTitle';

const TYPES = [['', 'All'], ['buy', 'Buy'], ['rent', 'Rent']] as const;
const FILTER_KEYS = ['q', 'type', 'category', 'city', 'sort'];

export function ProductsPage() {
  usePageTitle('Studio Products: buy, sell and rent photo studio equipment | PickSnap');
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get('q') ?? '');
  const [data, setData] = useState<ListingPage | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [more, setMore] = useState(false);

  const query = FILTER_KEYS.filter((k) => params.get(k)).map((k) => `${k}=${encodeURIComponent(params.get(k)!)}`).join('&');
  const q = params.get('q') ?? '';
  const filtered = ['q', 'type', 'category', 'city'].some((k) => params.get(k));
  useEffect(() => setText(q), [q]); // Back and "Clear filters" also change the search box

  useEffect(() => {
    let current = true;
    setError('');
    api<ListingPage>(`/products${query ? `?${query}` : ''}`)
      .then((r) => { if (current) setData(r); })
      .catch(() => { if (current) setError('Could not load the products.'); });
    return () => { current = false; };
  }, [query, attempt]);

  function change(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  async function loadMore() {
    if (!data?.next_page) return;
    const asked = query;
    setMore(true);
    try {
      const r = await api<ListingPage>(`/products?${asked ? `${asked}&` : ''}page=${data.next_page}`);
      // Keep only what is new, in case something was listed or sold meanwhile.
      setData((d) => (d === data ? { ...r, results: [...d.results, ...r.results.filter((n) => !d.results.some((o) => o.id === n.id))] } : d));
    } catch {
      setError('Could not load more products.');
    } finally {
      setMore(false);
    }
  }

  return (
    <PublicShell>
      <div className="home-wrap shop">
        <div className="shop-head">
          <div>
            <h1>Studio Products</h1>
            <p className="muted">Buy or rent equipment from photo studios and vendors. <a href="#watch">Watch how it works</a></p>
          </div>
          <Link to="/my-products/new" className="button secondary">Sell or rent out yours</Link>
        </div>

        <form className="shop-search" role="search" onSubmit={(e) => { e.preventDefault(); change('q', text.trim()); }}>
          <input type="search" className="text" aria-label="Search products" placeholder="Search cameras, lenses, lights…"
            value={text} maxLength={100} onChange={(e) => setText(e.target.value)} />
          <button type="submit">Search</button>
        </form>

        <div className="shop-filters">
          <div className="tabs" role="group" aria-label="Buy or rent">
            {TYPES.map(([key, label]) => {
              const on = (params.get('type') ?? '') === key;
              return <button key={key} type="button" aria-pressed={on} className={on ? 'tab active' : 'tab'} onClick={() => change('type', key)}>{label}</button>;
            })}
          </div>
          <select aria-label="Category" value={params.get('category') ?? ''} onChange={(e) => change('category', e.target.value)}>
            <option value="">All categories</option>
            {CATEGORIES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <select aria-label="City" value={params.get('city') ?? ''} onChange={(e) => change('city', e.target.value)}>
            <option value="">All cities</option>
            {[...new Set([...(data?.cities ?? []), ...(params.get('city') ? [params.get('city')!] : [])])]
              .map((city) => <option key={city} value={city}>{city}</option>)}
          </select>
          <select aria-label="Sort by" value={params.get('sort') ?? ''} onChange={(e) => change('sort', e.target.value)}>
            <option value="">Newest first</option>
            <option value="low">{params.get('type') === 'rent' ? 'Rent: low to high' : 'Price: low to high'}</option>
            <option value="high">{params.get('type') === 'rent' ? 'Rent: high to low' : 'Price: high to low'}</option>
          </select>
        </div>

        {error && (
          <p className="form-error" role="alert">
            {error} <button type="button" className="link" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </p>
        )}
        {!data && !error && <SkeletonCards label="Loading products…" />}
        {data && (
          <>
            <p className="muted shop-count" role="status">
              {data.count.toLocaleString('en-IN')} {data.count === 1 ? 'product' : 'products'}
              {filtered && <> · <button type="button" className="link" onClick={() => setParams({}, { replace: true })}>Clear filters</button></>}
            </p>
            {data.results.length === 0 ? (
              <div className="empty">
                <PhotosIcon />
                <h2>{filtered ? 'Nothing matches yet' : 'No products yet'}</h2>
                <p>{filtered ? 'Try fewer filters or a different word.' : 'Be the first to list equipment to sell or rent.'}</p>
                {!filtered && <Link className="button" to="/my-products/new">List a product</Link>}
              </div>
            ) : (
              <ul className="cards product-cards">{data.results.map((item) => <ProductCard key={item.id} item={item} />)}</ul>
            )}
            {data.next_page && (
              <div className="actions center">
                <button type="button" className="secondary" disabled={more} onClick={loadMore}>{more ? 'Loading…' : 'Show more'}</button>
              </div>
            )}
          </>
        )}
      </div>
      <ServiceVideos service="products">New here? <span className="accent">Watch how it works.</span></ServiceVideos>
    </PublicShell>
  );
}

export default ProductsPage;
