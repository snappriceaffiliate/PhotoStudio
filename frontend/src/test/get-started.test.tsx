// @vitest-environment jsdom
/** The Get started list for new studios (Home) and vendors (their products). */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { callsTo, installBrowserMocks, mockApi, owner, press, renderApp, reply, session, typeInto } from './harness';

installBrowserMocks();

const none = { event: false, photos: false, shared: false, chosen: false };
const home = (start: unknown) => ({ events: {}, albums: {}, products: {}, enquiries_this_week: 0, start });
const list = () => screen.findByRole('region', { name: 'Get started' });
const buttons = (region: HTMLElement) => within(region).getAllByRole('listitem').flatMap((li) => within(li).queryAllByRole('link')).map((a) => [a.textContent, a.getAttribute('href')]);

describe('a new studio', () => {
  it('sees the steps, with a button on the next one only', async () => {
    mockApi({ ...session({ ...owner, email_verified: false }).routes, 'GET /api/v1/studio/home': home({ done: none, next_id: null, logo: false }) });
    const { container } = renderApp('/home');
    const region = await list();
    expect(within(region).getByText('0 of 5 done')).toBeTruthy();
    expect(within(region).getByText('Open the link we sent to owner@lens.test.')).toBeTruthy();
    expect(buttons(region)).toEqual([['Create event', '/events?new=1']]);
    expect(within(region).getByRole('link', { name: 'Start an album from a folder' }).getAttribute('href')).toBe('/albums');
    expect(within(region).getByRole('link', { name: 'add your logo' })).toBeTruthy();
    expect((await axe.run(container, { runOnly: ['wcag2a', 'wcag2aa'], rules: { 'color-contrast': { enabled: false } } })).violations.map((v) => v.id)).toEqual([]);
  });

  it.each([
    [{ ...none, event: true }, 'Upload photos', '2 of 5 done'],
    [{ ...none, event: true, photos: true }, 'Share gallery', '3 of 5 done'],
    [{ event: true, photos: true, shared: true, chosen: false }, 'Open event', '4 of 5 done'],
  ])('is led on to the right event: %o', async (done, label, progress) => {
    mockApi({ ...session(owner).routes, 'GET /api/v1/studio/home': home({ done, next_id: 'e1', logo: true }) });
    renderApp('/home');
    const region = await list();
    expect(buttons(region)).toEqual([[label, '/events/e1']]);
    expect(within(region).getByText(progress)).toBeTruthy();
    expect(within(region).queryByRole('link', { name: 'add your logo' })).toBeNull();
  });

  it('is not asked to confirm an email that the server does not need', async () => {
    mockApi({ ...session({ ...owner, sharing: { client_email: false, confirm_email_first: false } }).routes, 'GET /api/v1/studio/home': home({ done: none, next_id: null, logo: true }) });
    renderApp('/home');
    expect(within(await list()).getByText('0 of 4 done')).toBeTruthy();
  });

  it('goes from the first event straight to its page', async () => {
    const calls = mockApi({ ...session(owner).routes, 'GET /api/v1/studio/home': home({ done: none, next_id: null, logo: true }), 'GET /api/v1/events': [], 'POST /api/v1/events': { id: 'e9' }, 'GET /api/v1/events/e9': () => reply(404, { detail: 'Opened e9' }) });
    renderApp('/home');
    fireEvent.click(within(await list()).getByRole('link', { name: 'Create event' }));
    await screen.findByRole('heading', { name: 'New event' });
    typeInto('Event name', 'Priya and Arun');
    press('Create event');
    await waitFor(() => expect(callsTo(calls, 'GET', '/api/v1/events/e9')).toHaveLength(1));
  });

  it('can hide the list, and is told when that fails', async () => {
    let works = false;
    mockApi({ ...session(owner).routes, 'GET /api/v1/studio/home': home({ done: none, next_id: null, logo: true }), 'POST /api/v1/studio/home': () => (works ? reply(204) : reply(500, {})) });
    renderApp('/home');
    await list();
    expect(screen.getByRole('link', { name: 'Watch how it works' }).getAttribute('href')).toBe('/photo-selection#watch');
    press('Hide this list');
    expect((await screen.findByRole('alert')).textContent).toContain('Try again');
    works = true;
    press('Hide this list');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Get started' })).toBeNull());
  });
});

describe('a new vendor', () => {
  const vendor = { ...owner, studio: { ...owner.studio, kind: 'vendor' }, billing: null };
  it('sees its own steps above its products', async () => {
    mockApi({ ...session(vendor).routes, 'GET /api/v1/my-products': [], 'GET /api/v1/studio/home': home({ done: { profile: true, product: true, sent: false, live: false }, next_id: 'p1' }) });
    renderApp('/my-products');
    const region = await list();
    expect(within(region).getByText('2 of 4 done')).toBeTruthy();
    expect(buttons(region)).toEqual([['Finish product', '/my-products/p1']]);
  });
  it('only waits once the product is sent', async () => {
    mockApi({ ...session(vendor).routes, 'GET /api/v1/my-products': [], 'GET /api/v1/studio/home': home({ done: { profile: true, product: true, sent: true, live: false }, next_id: null }) });
    renderApp('/my-products');
    expect(buttons(await list())).toEqual([]);
  });
});
