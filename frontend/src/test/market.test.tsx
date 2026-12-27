// @vitest-environment jsdom
/** The general home page, Studio Products, and the seller's screens. */
import axe from 'axe-core';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { enquiryText } from '../market/listing';
import { answerConfirm, callsTo, installBrowserMocks, mockApi, owner, press, renderApp, reply, session, typeInto } from './harness';

vi.mock('../market/listingPhoto', () => ({ makeListingPhoto: vi.fn(async () => new Blob(['webp'], { type: 'image/webp' })) }));

installBrowserMocks();

const vendor = { ...owner, id: 'v1', billing: null, studio: { id: 's2', name: 'Camera House', slug: 'camera-house', kind: 'vendor' } };
const camera = {
  id: 'p1', title: 'Sony A7 IV body', category: 'cameras', condition: 'good', city: 'Chennai',
  sale_price: 145000, rent_per_day: 2500, deposit: 20000, cover_url: '/c.webp', seller: { name: 'Lens and Light', kind: 'studio' },
};
const detail = { ...camera, description: 'Two years old.', photos: [{ id: 'f1', url: '/1.webp', thumb_url: '/1t.webp' }, { id: 'f2', url: '/2.webp', thumb_url: '/2t.webp' }] };
const mine = { ...detail, status: 'live', review_note: '', enquiry_count: 1 };
const page = (results: unknown[], extra = {}) => ({ count: results.length, next_page: null, cities: ['Chennai', 'Madurai'], results, ...extra });

async function violations() {
  const result = await axe.run(document.body, { runOnly: ['wcag2a', 'wcag2aa'], rules: { 'color-contrast': { enabled: false } } });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

describe('general home page', () => {
  it('offers all three services and the newest products', async () => {
    mockApi({ ...session().routes, 'GET /api/v1/products': page([camera]) });
    renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: /Everything your\s*photo studio needs/ })).toBeTruthy();
    const services = within(screen.getByRole('list', { name: 'Our services' }));
    expect(services.getByRole('link', { name: 'Photo Selection' }).getAttribute('href')).toBe('/photo-selection');
    expect(services.getByRole('link', { name: 'Album Design' }).getAttribute('href')).toBe('/album-design');
    expect(services.getByRole('link', { name: 'Studio Products' }).getAttribute('href')).toBe('/products');
    expect((await screen.findByRole('link', { name: 'Sony A7 IV body' })).getAttribute('href')).toBe('/products/p1');
    expect(await violations()).toEqual([]);
  });

  it('hides the products section when there are none', async () => {
    mockApi({ ...session().routes, 'GET /api/v1/products': page([]) });
    renderApp('/');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('heading', { name: /New in/ })).toBeNull();
  });
});

describe('browsing products', () => {
  it('filters through the server and clears again', async () => {
    const calls = mockApi({ ...session().routes, 'GET /api/v1/products': (c: { query: string }) => page(c.query.includes('category=drones') ? [] : [camera]) });
    renderApp('/products');
    expect(await screen.findByText('₹1,45,000')).toBeTruthy();
    expect(screen.getByText('1 product')).toBeTruthy();
    expect(await violations()).toEqual([]);
    press('Rent');
    typeInto('Search products', ' sony ');
    press('Search');
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'drones' } });
    expect(await screen.findByText('Nothing matches yet')).toBeTruthy();
    expect(callsTo(calls, 'GET', '/api/v1/products').at(-1)?.query).toBe('q=sony&type=rent&category=drones');
    press('Clear filters');
    expect(await screen.findByText('Sony A7 IV body')).toBeTruthy();
    expect((screen.getByLabelText('Search products') as HTMLInputElement).value).toBe('');
  });

  it('loads more without repeating a product', async () => {
    mockApi({
      ...session().routes,
      'GET /api/v1/products': (c: { query: string }) =>
        c.query.includes('page=2') ? page([camera, { ...camera, id: 'p2', title: 'Godox light' }], { count: 2 }) : page([camera], { count: 2, next_page: 2 }),
    });
    renderApp('/products');
    fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    expect(await screen.findByText('Godox light')).toBeTruthy();
    expect(screen.getAllByText('Sony A7 IV body')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });
});

describe('one product', () => {
  it('sends a rental enquiry, then opens WhatsApp to the seller', async () => {
    const calls = mockApi({
      ...session().routes,
      'GET /api/v1/products/p1': detail,
      'POST /api/v1/products/p1/enquiries': reply(201, { seller_name: 'Lens and Light', seller_phone: '919876543210' }),
    });
    renderApp('/products/p1');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sony A7 IV body' })).toBeTruthy();
    expect(await violations()).toEqual([]);
    press('Show photo 2');
    expect(screen.getByAltText('Sony A7 IV body, photo 2 of 2').getAttribute('src')).toBe('/2.webp');
    press('Rent');
    typeInto('From', '2027-01-24');
    typeInto('To', '2027-01-25');
    typeInto('Your name', 'Anu');
    typeInto('Your WhatsApp number', '98765 43211');
    press('Send enquiry');
    const link = await screen.findByRole('link', { name: 'Message on WhatsApp' });
    expect(link.getAttribute('href')).toContain('https://wa.me/919876543210?text=');
    expect(decodeURIComponent(link.getAttribute('href')!)).toContain('24 Jan 2027 to 25 Jan 2027');
    expect(callsTo(calls, 'POST', '/api/v1/products/p1/enquiries')[0].body).toEqual({
      kind: 'rent', name: 'Anu', phone: '98765 43211', message: '', from_date: '2027-01-24', to_date: '2027-01-25',
    });
  });

  it('says when a product is gone', async () => {
    mockApi({ ...session().routes });
    renderApp('/products/p9');
    expect(await screen.findByRole('heading', { name: 'This product is not available' })).toBeTruthy();
  });

  it('writes a clear message to the seller', () => {
    expect(enquiryText({ id: 'p1', title: 'Sony A7 IV' }, { kind: 'buy', name: 'Anu ', message: '', from_date: '', to_date: '' }, 'https://picksnap.in'))
      .toBe('Hello, I am Anu. I would like to buy *Sony A7 IV*.\n\nhttps://picksnap.in/products/p1');
  });
});

describe('selling', () => {
  function fillNew() {
    fireEvent.change(screen.getByLabelText('Add photos'), { target: { files: [new File(['a'], 'a.jpg'), new File(['b'], 'b.jpg')] } });
    typeInto('Product name', 'Sony A7 IV body');
    typeInto('Category', 'cameras');
    typeInto('Condition', 'good');
    typeInto('Selling price (₹)', '₹1,45,000');
  }

  it('creates, uploads photos and sends for approval', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const draft = { ...mine, status: 'draft', photos: [] };
    const calls = mockApi({
      ...session(owner).routes,
      'GET /api/v1/studio/profile': { city: 'Chennai' },
      'POST /api/v1/my-products': reply(201, draft),
      'POST /api/v1/my-products/p1/photos': () => reply(201, draft),
      'POST /api/v1/my-products/p1/status': { ...draft, status: 'pending' },
      'GET /api/v1/my-products': [{ ...mine, status: 'pending' }],
    });
    renderApp('/my-products/new');
    await screen.findByRole('heading', { name: 'Add a product' });
    expect(await violations()).toEqual([]);
    fillNew();
    await screen.findByAltText('Photo 2');
    press('Send for approval');
    expect(await screen.findByText('Sony A7 IV body is saved and waiting for approval.')).toBeTruthy();
    expect(callsTo(calls, 'POST', '/api/v1/my-products')[0].body).toMatchObject({ sale_price: 145000, rent_per_day: null, city: 'Chennai' });
    expect(callsTo(calls, 'POST', '/api/v1/my-products/p1/photos')).toHaveLength(2);
    expect(callsTo(calls, 'POST', '/api/v1/my-products/p1/status')[0].body).toEqual({ action: 'submit' });
  });

  it('carries on after a failed upload instead of adding the product twice', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const draft = { ...mine, status: 'draft', photos: [] };
    let uploads = 0;
    const calls = mockApi({
      ...session(owner).routes,
      'GET /api/v1/studio/profile': { city: 'Chennai' },
      'POST /api/v1/my-products': reply(201, draft),
      'PATCH /api/v1/my-products/p1': draft,
      'POST /api/v1/my-products/p1/photos': () => (++uploads === 2 ? reply(400, { photo: ['This photo is too large.'] }) : reply(201, draft)),
      'POST /api/v1/my-products/p1/status': { ...draft, status: 'pending' },
      'GET /api/v1/my-products': [],
    });
    renderApp('/my-products/new');
    await screen.findByRole('heading', { name: 'Add a product' });
    fillNew();
    await screen.findByAltText('Photo 2');
    press('Send for approval');
    expect(await screen.findByText('This photo is too large.')).toBeTruthy();
    press('Send for approval');
    await screen.findByRole('heading', { name: 'Products' });
    expect(callsTo(calls, 'POST', '/api/v1/my-products')).toHaveLength(1);
    expect(uploads).toBe(3);
  });

  it('asks for what is missing before sending anything', async () => {
    const calls = mockApi({ ...session(owner).routes, 'GET /api/v1/studio/profile': { city: '' } });
    renderApp('/my-products/new');
    await screen.findByRole('heading', { name: 'Add a product' });
    press('Send for approval');
    expect(await screen.findByText('Add at least one photo of the product.')).toBeTruthy();
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });

  it('lists products with their status and lets the seller pause or delete', async () => {
    const calls = mockApi({
      ...session(owner).routes,
      'GET /api/v1/my-products': [mine, { ...mine, id: 'p2', title: 'Old light', status: 'rejected', review_note: 'Add a clearer photo.' }],
      'POST /api/v1/my-products/p1/status': { ...mine, status: 'paused' },
      'DELETE /api/v1/my-products/p2': () => reply(204),
    });
    renderApp('/my-products');
    expect(await screen.findByText('Add a clearer photo.')).toBeTruthy();
    expect(await violations()).toEqual([]);
    press('Pause');
    expect(await screen.findByText('Paused')).toBeTruthy();
    expect(callsTo(calls, 'POST', '/api/v1/my-products/p1/status')[0].body).toEqual({ action: 'pause' });
    press('Delete Old light');
    await answerConfirm('Delete product');
    await waitFor(() => expect(screen.queryByText('Old light')).toBeNull());
  });

  it('shows enquiries with a WhatsApp reply', async () => {
    mockApi({
      ...session(owner).routes,
      'GET /api/v1/my-products/enquiries': [{
        id: 'e1', listing_id: 'p1', listing_title: 'Sony A7 IV body', kind: 'rent', name: 'Anu', phone: '919876543211',
        message: 'For a wedding', from_date: '2027-01-24', to_date: '2027-01-25', created_at: '2026-12-26T10:00:00Z',
      }],
    });
    renderApp('/my-products?tab=enquiries');
    expect(await screen.findByText('For a wedding')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Reply on WhatsApp' }).getAttribute('href')).toContain('wa.me/919876543211');
  });
});

describe('vendors', () => {
  it('sign up as a vendor and land on their products', async () => {
    const s = session();
    const calls = mockApi({ ...s.routes, 'POST /api/v1/auth/signup': () => { s.state.user = vendor; return reply(201, { user: vendor }); }, 'GET /api/v1/my-products': [] });
    renderApp('/signup/vendor');
    await screen.findByLabelText('Business name');
    typeInto('Business name', 'Camera House');
    press('Create account');
    expect(await screen.findByText('List your first product')).toBeTruthy();
    expect(callsTo(calls, 'POST', '/api/v1/auth/signup')[0].body).toMatchObject({ kind: 'vendor', studio_name: 'Camera House' });
  });

  it('see products and settings only', async () => {
    mockApi({ ...session(vendor).routes, 'GET /api/v1/my-products': [] });
    renderApp('/events');
    expect(await screen.findByText('List your first product')).toBeTruthy();
    const menu = within(screen.getByRole('navigation', { name: 'Main' }));
    expect(menu.getAllByRole('link').map((a) => a.textContent)).toEqual(['Products', 'Settings']);
  });
});
