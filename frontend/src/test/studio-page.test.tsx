// @vitest-environment jsdom
/** A studio's public page, its enquiry form, and the owner's editor. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { answerConfirm, callsTo, installBrowserMocks, mockApi, owner, press, renderApp, reply, session, staff, typeInto } from './harness';

vi.mock('../compression/compress', async (original) => ({
  ...(await original<object>()),
  compressFile: vi.fn(async (file: File) => {
    if (file.name === 'bad.jpg') throw new Error('No image found');
    return { preview: { blob: new Blob(['x'], { type: 'image/webp' }) } };
  }),
}));

installBrowserMocks();

const photo = (id: string) => ({ id, url: `/${id}.webp`, width: 1500, height: 1000 });
const shown = {
  live: true, name: 'Marigold', about: 'Quiet, honest photos.', services: ['Wedding films', 'Drone'], areas: 'Chennai', starting_price: 45000,
  photos: [photo('p1'), photo('p2')], phone: '919876543210', website: 'https://www.marigold.in/', instagram: 'marigold', branding: null,
};
const editor = {
  published: false, slug: 'lens', url: 'https://picksnap.in/s/lens', about: '', services: [], service_options: ['Wedding films', 'Drone'], areas: '',
  starting_price: null, photos: [photo('p1'), photo('p2')], max_photos: 3, has_phone: true,
};
const PUBLIC = '/api/v1/public/studios/lens';

describe('what a couple sees', () => {
  it('shows the studio and sends an enquiry', async () => {
    const calls = mockApi({ ...session().routes, [`GET ${PUBLIC}`]: shown, [`POST ${PUBLIC}/enquiries`]: () => reply(201, { sent: true }) });
    renderApp('/s/lens');
    expect(await screen.findByRole('heading', { level: 1, name: 'Marigold' })).toBeTruthy();
    expect(screen.getByText('₹45,000')).toBeTruthy();
    expect(screen.getByText('Wedding films').tagName).toBe('LI');
    expect(screen.getByText('marigold.in')).toBeTruthy();
    // Without a colour of its own the page keeps ours: .branded would leave the buttons with none.
    expect(document.querySelector('.branded')).toBeNull();
    expect(document.title).toBe('Marigold: wedding photography in Chennai');
    typeInto('Your name', 'Priya');
    typeInto('WhatsApp number', '98765 43210');
    typeInto('City or venue', 'Madurai');
    press('Send enquiry');
    expect(await screen.findByText('Enquiry sent')).toBeTruthy();
    expect(callsTo(calls, 'POST', `${PUBLIC}/enquiries`)[0].body).toMatchObject({
      name: 'Priya', phone: '98765 43210', occasion: 'Wedding', venue: 'Madurai', date: null, company: '',
    });
  });

  it('opens the photos full screen, by arrow keys too', async () => {
    mockApi({ ...session().routes, [`GET ${PUBLIC}`]: { ...shown, photos: ['p1', 'p2', 'p3', 'p4', 'p5'].map(photo) } });
    renderApp('/s/lens');
    fireEvent.click(await screen.findByRole('button', { name: 'Open photo 4 by Marigold' }));
    const viewer = screen.getByRole('dialog', { name: 'Photos by Marigold' });
    expect(within(viewer).getByRole('img').getAttribute('src')).toBe('/p4.webp');
    fireEvent.keyDown(viewer, { key: 'ArrowRight' });
    expect(within(viewer).getByText('5 of 5')).toBeTruthy();
    fireEvent.keyDown(viewer, { key: 'ArrowRight' });
    expect(within(viewer).getByText('1 of 5')).toBeTruthy();
    fireEvent.keyDown(viewer, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens the extra boxes when the mistake is in one of them', async () => {
    mockApi({ ...session().routes, [`GET ${PUBLIC}`]: shown, [`POST ${PUBLIC}/enquiries`]: () => reply(400, { email: ['Enter a valid email address.'] }) });
    renderApp('/s/lens');
    await screen.findByLabelText('Your name');
    expect(document.querySelector('details')!.open).toBe(false);
    press('Send enquiry');
    expect(await screen.findByText('Enter a valid email address.')).toBeTruthy();
    expect(document.querySelector('details')!.open).toBe(true);
  });

  it('points at the mistake and keeps what was typed', async () => {
    mockApi({
      ...session().routes, [`GET ${PUBLIC}`]: shown,
      [`POST ${PUBLIC}/enquiries`]: () => reply(400, { phone: ['Enter a 10-digit Indian mobile number.'] }),
    });
    renderApp('/s/lens');
    await screen.findByLabelText('Your name');
    typeInto('Your name', 'Priya');
    press('Send enquiry');
    expect(await screen.findByText('Enter a 10-digit Indian mobile number.')).toBeTruthy();
    expect((screen.getByLabelText('Your name') as HTMLInputElement).value).toBe('Priya');
  });

  it('leaves out what the studio did not fill in', async () => {
    mockApi({
      ...session().routes,
      [`GET ${PUBLIC}`]: { ...shown, about: '', services: [], areas: '', starting_price: null, phone: '', website: '', instagram: '', photos: [photo('p1')] },
    });
    renderApp('/s/lens');
    await screen.findByRole('heading', { level: 1, name: 'Marigold' });
    for (const text of ['What we do', 'Packages from', 'Instagram', 'WhatsApp', 'Chat on WhatsApp']) expect(screen.queryByText(text)).toBeNull();
  });

  it('says so when there is no such page', async () => {
    mockApi(session().routes);
    renderApp('/s/nobody');
    expect(await screen.findByText('This page is not available')).toBeTruthy();
  });

  it('a draft says it is not public, and its form is off', async () => {
    mockApi({ ...session(owner).routes, [`GET ${PUBLIC}`]: { ...shown, live: false } });
    renderApp('/s/lens');
    expect(await screen.findByRole('link', { name: 'Publish it' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send enquiry' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Settings, Public page', () => {
  it('publishes, and takes it down only after asking', async () => {
    const calls = mockApi({
      ...session(owner).routes, 'GET /api/v1/studio/page': editor,
      'PUT /api/v1/studio/page/published': (c: { body: unknown }) => ({ ...editor, ...(c.body as object) }),
    });
    renderApp('/settings/page');
    fireEvent.click(await screen.findByRole('button', { name: 'Publish page' }));
    expect(await screen.findByRole('link', { name: 'picksnap.in/s/lens' })).toBeTruthy();
    press('Take it down');
    expect(await answerConfirm('Take it down')).toContain('stops working');
    expect(await screen.findByText('Your page is not live yet')).toBeTruthy();
    expect(callsTo(calls, 'PUT', '/api/v1/studio/page/published').map((c) => c.body)).toEqual([{ published: true }, { published: false }]);
  });

  it('adds photos up to the limit and names the ones that failed', async () => {
    const calls = mockApi({
      ...session(owner).routes, 'GET /api/v1/studio/page': { ...editor, photos: [photo('p1')] },
      'POST /api/v1/studio/page/photos': editor,
    });
    renderApp('/settings/page');
    const file = (name: string) => new File(['x'], name, { type: 'image/jpeg' });
    fireEvent.change(await screen.findByLabelText('Choose photos'), { target: { files: [file('a.jpg'), file('bad.jpg'), file('c.jpg')] } });
    expect(await screen.findByText(/only the first 2 were added\. bad\.jpg: No image found/)).toBeTruthy();
    expect(callsTo(calls, 'POST', '/api/v1/studio/page/photos')).toHaveLength(1);
  });

  it('changes the cover and removes a photo', async () => {
    const calls = mockApi({
      ...session(owner).routes, 'GET /api/v1/studio/page': editor,
      'PUT /api/v1/studio/page/photos': { ...editor, photos: [photo('p2'), photo('p1')] },
      'DELETE /api/v1/studio/page/photos/p1': { ...editor, photos: [photo('p2')] },
    });
    renderApp('/settings/page');
    fireEvent.click(await screen.findByRole('button', { name: 'Make photo 2 the cover' }));
    await waitFor(() => expect(callsTo(calls, 'PUT', '/api/v1/studio/page/photos')[0].body).toEqual({ ids: ['p2', 'p1'] }));
    await waitFor(() => expect(screen.getByAltText('Photo 1').getAttribute('src')).toBe('/p2.webp'));
    press('Remove photo 2');
    await waitFor(() => expect(screen.queryByAltText('Photo 2')).toBeNull());
  });

  it('saves the words, with the price as a plain number', async () => {
    const calls = mockApi({ ...session(owner).routes, 'GET /api/v1/studio/page': editor, 'PATCH /api/v1/studio/page': editor });
    renderApp('/settings/page');
    fireEvent.click(await screen.findByLabelText('Drone'));
    typeInto('Packages start from (₹)', '₹45,000');
    typeInto('Cities you work in', 'Chennai');
    press('Save page');
    expect(await screen.findByText('Page saved.')).toBeTruthy();
    expect(callsTo(calls, 'PATCH', '/api/v1/studio/page')[0].body).toEqual({
      about: '', services: ['Drone'], areas: 'Chennai', starting_price: '45000', slug: 'lens',
    });
  });

  it('is for the owner only', async () => {
    mockApi(session(staff).routes);
    renderApp('/settings/page');
    expect(await screen.findByText('Only the studio owner can change the public page.')).toBeTruthy();
  });
});

it('Clients points out enquiries from the page', async () => {
  const row = {
    id: 'b1', client_name: 'Priya', phone: '919876543210', package: '', stage: 'enquiry', gallery_stage: null, functions: [], event: null, money: null,
    source: 'page', created_at: '2026-12-01T00:00:00Z',
  };
  mockApi({ ...session(owner).routes, 'GET /api/v1/bookings': { overview: { week: [], waiting_for_selection: 0, money: null }, results: [row] } });
  renderApp('/clients');
  expect(await screen.findByText(/1 enquiry from your public page/)).toBeTruthy();
  press('See it');
  expect(await screen.findByText('From your page')).toBeTruthy();
});
