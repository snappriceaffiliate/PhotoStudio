// @vitest-environment jsdom
/** Payment reminders: the message, the Reminders page, one client, and the settings. */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { reminderMessage } from '../clients/bookings';
import { callsTo, installBrowserMocks, mockApi, owner, press, renderApp, reply, session, staff, typeInto } from './harness';

installBrowserMocks();

const ask = { amount: 40000, overdue: 40000, lines: [{ due_on: '2026-12-01', amount: 40000, overdue: true }] };
const photos = { 'GET /api/v1/reminders': { count: 0, max_reminders: 3, results: [] } };
const client = (reminders: object) => ({
  id: 'b1', client_name: 'Priya', phone: '919876543210', other_phone: '', email: '', package: '', notes: '', stage: 'booked',
  gallery_stage: null, functions: [], event: null, payments: [], created_at: '2026-12-01T00:00:00Z', reminders,
  money: { price: 50000, paid: 10000, balance: 40000, overdue: 40000, due_soon: 0, next_due: null, plan: [], unplanned: 0 },
});

describe('the message', () => {
  it('gives the amount, date and UPI ID', () => {
    const text = reminderMessage({ clientName: 'Priya', studioName: 'Lens', ask, upiId: 'lens@okaxis' });
    expect(text).toContain('*₹40,000* was due on 1 Dec 2026.');
    expect(text).toContain('lens@okaxis');
    expect(text).toContain('already paid');
  });

  it('lists several payments with a total, and leaves out a missing UPI ID', () => {
    const lines = [...ask.lines, { due_on: '2027-01-02', amount: 5000, overdue: false }];
    const text = reminderMessage({ clientName: 'Priya', studioName: 'Lens', ask: { ...ask, amount: 45000, lines }, upiId: '' });
    expect(text).toContain('• ₹5,000 is due on 2 Jan 2027');
    expect(text).toContain('*Total:* ₹45,000');
    expect(text).not.toContain('UPI');
  });
});

describe('the Reminders page', () => {
  it('sends on WhatsApp, records it, and asks for a missing UPI ID', async () => {
    let results = [{ id: 'b1', client_name: 'Priya', phone: '919876543210', ...ask }];
    const calls = mockApi({
      ...session(owner).routes, ...photos,
      'GET /api/v1/bookings/reminders': () => ({ upi_id: '', results }),
      'POST /api/v1/bookings/b1/reminders': () => { results = []; return client({ paused: false, ask, sent: [] }); },
    });
    renderApp('/reminders');
    expect(await screen.findByText('₹40,000 overdue since 1 Dec 2026')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add your UPI ID' }).getAttribute('href')).toBe('/settings/payments');
    const send = screen.getByRole('link', { name: 'Send on WhatsApp to +91 98765 43210' });
    expect(decodeURIComponent(send.getAttribute('href')!)).toContain('₹40,000');
    fireEvent.click(send);
    expect(await screen.findByText('No payment reminders to send.')).toBeTruthy();
    expect(callsTo(calls, 'POST', '/api/v1/bookings/b1/reminders')[0].body).toEqual({ channel: 'whatsapp' });
  });

  it('staff who may not see payments get only the photo reminders', async () => {
    const calls = mockApi({ ...session(staff).routes, ...photos });
    renderApp('/reminders');
    expect(await screen.findByText('No reminders due')).toBeTruthy();
    expect(screen.queryByText('Payments')).toBeNull();
    expect(callsTo(calls, 'GET', '/api/v1/bookings/reminders')).toHaveLength(0);
  });
});

it('one client: ask now, pause, and see what was sent', async () => {
  const calls = mockApi({
    ...session(owner).routes,
    'GET /api/v1/studio/payments': { upi_id: 'lens@okaxis', email_clients: false, email_allowed: true },
    'GET /api/v1/bookings/b1': client({ paused: false, ask, sent: [{ id: 'r1', channel: 'email', at: '2026-12-04T05:00:00Z' }] }),
    'PATCH /api/v1/bookings/b1/reminders': client({ paused: true, ask, sent: [] }),
  });
  renderApp('/clients/b1');
  const link = await screen.findByRole('link', { name: 'Ask for ₹40,000 on WhatsApp' });
  await waitFor(() => expect(decodeURIComponent(link.getAttribute('href')!)).toContain('lens@okaxis'));
  expect(screen.getByText('Emailed', { exact: false })).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Pause reminders for this client'));
  await waitFor(() => expect((screen.getByLabelText('Pause reminders for this client') as HTMLInputElement).checked).toBe(true));
  expect(callsTo(calls, 'PATCH', '/api/v1/bookings/b1/reminders')[0].body).toEqual({ paused: true });
});

describe('Settings, Payments', () => {
  it('saves the UPI ID and turns emails on', async () => {
    const calls = mockApi({
      ...session(owner).routes,
      'GET /api/v1/studio/payments': { upi_id: '', email_clients: false, email_allowed: true },
      'PATCH /api/v1/studio/payments': (c: { body: unknown }) => ({ ...(c.body as object), email_allowed: true }),
    });
    renderApp('/settings/payments');
    await screen.findByLabelText('UPI ID');
    typeInto('UPI ID', 'lens@okaxis');
    fireEvent.click(screen.getByLabelText('Email payment reminders to clients automatically'));
    press('Save payment settings');
    expect(await screen.findByText('Payment settings saved.')).toBeTruthy();
    expect(callsTo(calls, 'PATCH', '/api/v1/studio/payments')[0].body).toEqual({ upi_id: 'lens@okaxis', email_clients: true });
  });

  it('shows a wrong UPI ID, and that Starter has no automatic emails', async () => {
    mockApi({
      ...session(owner).routes,
      'GET /api/v1/studio/payments': { upi_id: 'x', email_clients: false, email_allowed: false },
      'PATCH /api/v1/studio/payments': () => reply(400, { upi_id: ['Enter a UPI ID like yourstudio@okhdfcbank.'] }),
    });
    renderApp('/settings/payments');
    expect(((await screen.findByLabelText('Email payment reminders to clients automatically')) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole('link', { name: 'See plans' })).toBeTruthy();
    press('Save payment settings');
    expect(await screen.findByText('Enter a UPI ID like yourstudio@okhdfcbank.')).toBeTruthy();
  });

  it('is for the owner only', async () => {
    mockApi(session(staff).routes);
    renderApp('/settings/payments');
    expect(await screen.findByText('Only the studio owner can change payment settings.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Payments' })).toBeNull();
  });
});
