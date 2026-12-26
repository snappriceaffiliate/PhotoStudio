// @vitest-environment jsdom
/** The Photo Selection page, and where "/" leads. */
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { installBrowserMocks, mockApi, owner, renderApp, session } from './harness';

installBrowserMocks();

const plans = {
  trial: { days: 21 },
  plans: [
    { code: 'starter', name: 'Starter', price_inr: 999, max_active_events: 5, max_photos_per_event: 3000, max_staff: 1, custom_theme: false },
    { code: 'studio', name: 'Studio', price_inr: 2499, max_active_events: 20, max_photos_per_event: 8000, max_staff: 3, custom_theme: true },
    { code: 'pro', name: 'Pro', price_inr: 5999, max_active_events: null, max_photos_per_event: 15000, max_staff: 10, custom_theme: true },
  ],
};

describe('home page', () => {
  it('shows visitors what PickSnap does, with the trial length and plans from the server', async () => {
    const { routes } = session();
    mockApi({ ...routes, 'GET /api/v1/plans': plans });
    renderApp('/photo-selection');
    expect(await screen.findByRole('heading', { level: 1, name: /Share every wedding/ })).toBeTruthy();
    expect((await screen.findAllByRole('link', { name: 'Start your 21-day free trial' }))[0].getAttribute('href')).toBe('/signup');

    const pricing = screen.getByRole('region', { name: /Transparent rates/ });
    const tiles = await within(pricing).findAllByRole('heading', { level: 3 });
    expect(tiles.map((h) => h.textContent)).toEqual(['Starter', 'Studio', 'Pro']);
    expect(within(pricing).getByText('₹2,499')).toBeTruthy();
    expect(within(pricing).getByText('Best value')).toBeTruthy();
    expect(within(pricing).getByText('Unlimited active events')).toBeTruthy();
    expect(within(pricing).getByText('Up to 15,000 photos per event')).toBeTruthy();
    // Every wedding photo that carries meaning has a description.
    for (const img of screen.getAllByRole('img').filter((i) => i.tagName === 'IMG')) {
      expect(img.getAttribute('alt')).toBeTruthy();
    }
  });

  it('still offers sign-up when the plans cannot be loaded', async () => {
    const { routes } = session();
    mockApi({ ...routes });
    renderApp('/photo-selection');
    const pricing = await screen.findByRole('region', { name: /Transparent rates/ });
    expect(within(pricing).getByRole('link', { name: 'Create a studio account' }).getAttribute('href')).toBe('/signup');
    expect(within(pricing).queryAllByRole('heading', { level: 3 })).toHaveLength(0);
    expect(screen.getAllByRole('link', { name: 'Log in' })[0].getAttribute('href')).toBe('/login');
  });

  it('sends logged-in studios straight to their events', async () => {
    const { routes } = session(owner);
    mockApi({ ...routes, 'GET /api/v1/events': [] });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Events' })).toBeTruthy();
  });
});
