// @vitest-environment jsdom
/** One login for every service: where it leads, and the Home screen. */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { newsOf } from '../pages/StudioHomePage';
import { installBrowserMocks, mockApi, owner, press, renderApp, reply, session, typeInto } from './harness';

installBrowserMocks();

const lists = { 'GET /api/v1/events': [], 'GET /api/v1/designs': [], 'GET /api/v1/my-products': [], 'GET /api/v1/products': { results: [], count: 0, next: null, previous: null } };
const vendor = { ...owner, studio: { ...owner.studio, kind: 'vendor' }, billing: null };

function visit(path: string, user: unknown = owner) {
  const s = session();
  mockApi({ ...s.routes, ...lists, 'GET /api/v1/billing/plans': [], 'POST /api/v1/auth/login': () => { s.state.user = user; return { user }; } });
  renderApp(path);
}
async function logIn() {
  fireEvent.click((await screen.findAllByRole('link', { name: 'Log in' }))[0]);
  await screen.findByRole('heading', { name: 'Log in to PickSnap' });
  typeInto('Email', 'owner@lens.test');
  typeInto('Password', 'a-strong-pass-91');
  press('Log in');
}

describe('logging in', () => {
  it.each([
    ['/', /^Hello/],
    ['/photo-selection', 'Events'],
    ['/album-design', 'Albums'],
    ['/products', 'Products'],
  ])('from %s opens the right screen', async (path, heading) => {
    visit(path);
    await logIn();
    expect(await screen.findByRole('heading', { name: heading, level: 1 })).toBeTruthy();
  });

  it('takes vendors to their products from anywhere', async () => {
    visit('/album-design', vendor);
    await logIn();
    expect(await screen.findByRole('heading', { name: 'Products', level: 1 })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Home' })).toBeNull();
  });

  it('tells couples to use their link', async () => {
    visit('/login');
    expect(await screen.findByText(/Open the link your studio sent you/)).toBeTruthy();
  });
});

describe('Home', () => {
  it('shows every service with what is waiting', async () => {
    mockApi({ ...session(owner).routes, 'GET /api/v1/studio/home': { events: { submitted: 2, shared: 1 }, albums: { changes: 1 }, products: { live: 3 }, enquiries_this_week: 1 } });
    const { container } = renderApp('/home');
    expect(await screen.findByText('2 selections received · 1 with clients')).toBeTruthy();
    expect(screen.getByText('1 client asked for changes')).toBeTruthy();
    expect(screen.getByText('1 enquiry this week · 3 live')).toBeTruthy();
    expect(['Photo Selection', 'Album Design', 'Studio Products'].map((name) => screen.getByRole('link', { name }).getAttribute('href'))).toEqual(['/events', '/albums', '/my-products']);
    expect((await axe.run(container, { runOnly: ['wcag2a', 'wcag2aa'], rules: { 'color-contrast': { enabled: false } } })).violations.map((v) => v.id)).toEqual([]);
  });

  it('still opens the services when the numbers cannot be loaded', async () => {
    mockApi({ ...session(owner).routes, 'GET /api/v1/studio/home': () => reply(500, {}) });
    renderApp('/home');
    await waitFor(() => expect(screen.getByRole('link', { name: 'Album Design' })).toBeTruthy());
  });

  it('says so when a service is not used yet', () => {
    expect(newsOf({ events: {}, albums: {}, products: {}, enquiries_this_week: 0 })).toEqual({ events: 'No events yet', albums: 'No albums yet', products: 'No products yet' });
    expect(newsOf({ events: { draft: 1 }, albums: {}, products: {}, enquiries_this_week: 0 }).events).toBe('1 event');
  });
});
