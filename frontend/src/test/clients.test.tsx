// @vitest-environment jsdom
/** Clients: the list and what needs attention, adding a client, money, status and receipts. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { keyFunction, receiptText, rupees, todayIso } from '../clients/bookings';
import { byDate } from '../clients/ClientsPage';
import { answerConfirm, callsTo, installBrowserMocks, mockApi, owner, press, renderApp, reply, session, staff, typeInto } from './harness';

installBrowserMocks();

const money = (o = {}) => ({ price: 150000, paid: 50000, balance: 100000, overdue: 0, due_soon: 0, next_due: null, plan: [], unplanned: 150000, ...o });
const payment = { id: 'p1', receipt_no: 7, amount: 50000, received_on: '2026-12-01', method: 'upi', note: '', cancelled_at: null };
const client = (o = {}) => ({
  id: 'b1', client_name: 'Priya and Arun', phone: '919876543210', other_phone: '', email: '', package: 'Gold', notes: '',
  stage: 'booked', gallery_stage: null, functions: [{ id: 'f1', name: 'Muhurtham', date: '2030-02-12', venue: 'Temple Hall' }],
  event: null, money: money(), payments: [payment], created_at: '2026-12-01T00:00:00Z', ...o,
});
const overview = (o = {}) => ({
  week: [], waiting_for_selection: 0,
  money: { to_collect: 100000, overdue: 0, overdue_clients: 0, due_soon: 0, due_soon_days: 7 }, ...o,
});
const signedIn = (routes: Record<string, unknown>, user: unknown = owner) => mockApi({ ...session(user).routes, ...routes });

describe('helpers', () => {
  it('writes rupees the Indian way and today as a local date', () => {
    expect(rupees(1234567)).toBe('₹12,34,567');
    expect(todayIso(new Date(2027, 0, 5, 0, 10))).toBe('2027-01-05');
  });

  it('picks the next function, or the last once all are over', () => {
    const f = (date: string | null) => ({ name: 'x', date, venue: '' });
    const list = [f('2027-01-01'), f('2027-01-10'), f(null)];
    expect(keyFunction(list, '2027-01-02')?.date).toBe('2027-01-10');
    expect(keyFunction(list, '2027-02-01')?.date).toBe('2027-01-10');
    expect(keyFunction([f(null)])).toBeNull();
  });

  it('sorts upcoming first, then the latest past, then no date', () => {
    const on = (date: string | null) => client({ id: String(date), functions: date ? [{ name: 'x', date, venue: '' }] : [] }) as never;
    const ids = [on(null), on('2020-01-01'), on('2031-01-01'), on('2022-01-01'), on('2030-01-01')].sort(byDate).map((c: { id: string }) => c.id);
    expect(ids).toEqual(['2030-01-01', '2031-01-01', '2022-01-01', '2020-01-01', 'null']);
  });

  it('writes the receipt message', () => {
    const text = receiptText({ clientName: 'Priya', studioName: 'Lens', payment: payment as never, balance: 0 });
    expect(text).toContain('*Amount:* ₹50,000');
    expect(text).toContain('Nil, paid in full');
  });
});

describe('the Clients page', () => {
  it('shows the week, the money, and filters and searches the list', async () => {
    const results = [
      client({ money: money({ overdue: 20000 }) }),
      client({ id: 'b2', client_name: 'Meena', stage: 'enquiry', phone: '919000011111' }),
    ];
    signedIn({ 'GET /api/v1/bookings': {
      overview: overview({
        week: [{ booking: 'b1', client_name: 'Priya and Arun', name: 'Haldi', date: todayIso(), venue: 'Home' }],
        waiting_for_selection: 1,
        money: { to_collect: 100000, overdue: 20000, overdue_clients: 1, due_soon: 0, due_soon_days: 7 },
      }), results,
    } });
    renderApp('/clients');
    expect(await screen.findByText('Today, Haldi at Home')).toBeTruthy();
    expect(screen.getByText('1 client is still choosing photos.', { exact: false })).toBeTruthy();
    expect(screen.getByText('₹1,00,000')).toBeTruthy();
    expect(screen.queryByText('Meena')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Enquiries/ }));
    expect(screen.getByText('Meena')).toBeTruthy();
    typeInto('Search clients', '98765');
    expect(screen.queryByText('Meena')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Priya and Arun' })).toBeTruthy();
    typeInto('Search clients', 'zzz');
    expect(screen.getByText('No client matches “zzz”.')).toBeTruthy();
    press('1 client');
    expect(screen.getByText('₹20,000 overdue')).toBeTruthy();
  });

  it('adds a client and opens their page', async () => {
    const calls = signedIn({
      'GET /api/v1/bookings': { overview: overview(), results: [] },
      'POST /api/v1/bookings': () => reply(201, client()),
      'GET /api/v1/bookings/b1': client(),
    });
    renderApp('/clients');
    expect(await screen.findByText('No clients yet')).toBeTruthy();
    press('New client');
    typeInto('Client or couple', 'Priya and Arun');
    typeInto('Total price (₹)', '150000');
    typeInto('Function 1 date', '2030-02-12');
    expect(screen.getByText(/Give each function a name/)).toBeTruthy();
    typeInto('Function 1 name', 'Muhurtham');
    press('Add client');
    expect(await screen.findByRole('heading', { level: 1, name: 'Priya and Arun' })).toBeTruthy();
    expect(callsTo(calls, 'POST', '/api/v1/bookings')[0].body).toMatchObject({
      client_name: 'Priya and Arun', price: 150000, stage: 'booked',
      functions: [{ name: 'Muhurtham', date: '2030-02-12', venue: '' }],
    });
  });

  it('staff without permission see no amounts and send no price', async () => {
    const hidden = client({ money: null, payments: null });
    const calls = signedIn({
      'GET /api/v1/bookings': { overview: overview({ money: null }), results: [hidden] },
      'POST /api/v1/bookings': () => reply(400, { client_name: ["Enter the client's name."] }),
      'GET /api/v1/bookings/b1': hidden,
    }, staff);
    renderApp('/clients');
    await screen.findByRole('heading', { name: 'Priya and Arun' });
    expect(document.body.textContent).not.toContain('₹');
    press('New client');
    expect(screen.queryByLabelText('Total price (₹)')).toBeNull();
    press('Add client');
    expect(await screen.findByText("Enter the client's name.")).toBeTruthy();
    expect(callsTo(calls, 'POST', '/api/v1/bookings')[0].body).not.toHaveProperty('price');
    fireEvent.click(screen.getByRole('link', { name: 'Priya and Arun' }));
    expect(await screen.findByText(/Payments are hidden/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete client' })).toBeNull();
  });
});

describe('one client', () => {
  it('moves the status on, and asks before cancelling', async () => {
    const calls = signedIn({
      'GET /api/v1/bookings/b1': client(),
      'PATCH /api/v1/bookings/b1': (c: { body: unknown }) => client(c.body as object),
    });
    renderApp('/clients/b1');
    fireEvent.click(await screen.findByRole('button', { name: 'Mark as “Shot”' }));
    expect(await screen.findByRole('button', { name: 'Mark as “Photos shared”' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Change status'), { target: { value: 'cancelled' } });
    await answerConfirm('Keep it');
    expect(callsTo(calls, 'PATCH', '/api/v1/bookings/b1')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Change status'), { target: { value: 'cancelled' } });
    await answerConfirm('Cancel booking');
    expect(await screen.findByText('This booking is cancelled.')).toBeTruthy();
  });

  it('cannot go back before what the gallery shows', async () => {
    signedIn({ 'GET /api/v1/bookings/b1': client({ stage: 'shared', gallery_stage: 'shared', event: { id: 'e1', title: 'Wedding', status: 'shared' } }) });
    renderApp('/clients/b1');
    const choices = within(await screen.findByLabelText('Change status')).getAllByRole('option') as HTMLOptionElement[];
    expect(choices.filter((o) => o.disabled).map((o) => o.value)).toEqual(['enquiry', 'booked', 'shot']);
  });

  it('records a payment, filled in with the next amount due', async () => {
    const calls = signedIn({
      'GET /api/v1/bookings/b1': client({ money: money({ next_due: { label: 'Second', amount: 40000, due_on: '2030-01-01' } }) }),
      'POST /api/v1/bookings/b1/payments': () => reply(201, client({ money: money({ paid: 90000, balance: 60000 }) })),
    });
    renderApp('/clients/b1');
    fireEvent.click(await screen.findByRole('button', { name: 'Record payment' }));
    expect((screen.getByLabelText('Amount received (₹)') as HTMLInputElement).value).toBe('40000');
    press('Save payment');
    expect(await screen.findByText('₹90,000 received of ₹1,50,000')).toBeTruthy();
    expect(callsTo(calls, 'POST', '/api/v1/bookings/b1/payments')[0].body).toMatchObject({ amount: 40000, method: 'upi', received_on: todayIso() });
  });

  it('plans payments and stops a plan above the price', async () => {
    const calls = signedIn({ 'GET /api/v1/bookings/b1': client(), 'PUT /api/v1/bookings/b1/plan': client() });
    renderApp('/clients/b1');
    fireEvent.click(await screen.findByRole('button', { name: 'Plan payments' }));
    typeInto('Payment 1 amount in rupees', '150001');
    expect(screen.getByText('₹1 more than the total price.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save plan' }) as HTMLButtonElement).disabled).toBe(true);
    typeInto('Payment 1 amount in rupees', '50000');
    press('Save plan');
    expect(await screen.findByText('Give each payment a name, an amount and a date.')).toBeTruthy();
    typeInto('Payment 1 due date', '2030-01-01');
    press('Save plan');
    await waitFor(() => expect(callsTo(calls, 'PUT', '/api/v1/bookings/b1/plan')[0].body).toEqual({
      plan: [{ label: 'Advance', amount: 50000, due_on: '2030-01-01' }],
    }));
  });

  it('creates the photo event, or links an earlier one', async () => {
    const event = { id: 'e1', title: 'Old wedding', status: 'draft' };
    const calls = signedIn({
      'GET /api/v1/bookings/b1': client(),
      'GET /api/v1/events': [event],
      'POST /api/v1/bookings/b1/event': () => reply(201, client({ event })),
    });
    renderApp('/clients/b1');
    fireEvent.click(await screen.findByRole('button', { name: 'Link one I already have' }));
    fireEvent.change(await screen.findByLabelText('Event'), { target: { value: 'e1' } });
    expect((await screen.findByRole('link', { name: 'Old wedding' })).getAttribute('href')).toBe('/events/e1');
    expect(callsTo(calls, 'POST', '/api/v1/bookings/b1/event')[0].body).toEqual({ event: 'e1' });
  });

  it('cancels a receipt and deletes the client only after confirming', async () => {
    const calls = signedIn({
      'GET /api/v1/bookings/b1': client(),
      'POST /api/v1/bookings/b1/payments/p1/cancel': client({ payments: [{ ...payment, cancelled_at: '2026-12-02T00:00:00Z' }] }),
      'DELETE /api/v1/bookings/b1': () => reply(204),
      'GET /api/v1/bookings': { overview: overview(), results: [] },
    });
    renderApp('/clients/b1');
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel receipt 7' }));
    await answerConfirm('Cancel receipt');
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Receipt 7' })).toBeNull());
    press('Delete client');
    await answerConfirm('Delete client', 'Priya and Arun');
    expect(await screen.findByText('No clients yet')).toBeTruthy();
    expect(callsTo(calls, 'DELETE', '/api/v1/bookings/b1')).toHaveLength(1);
  });

  it('says when the client does not exist', async () => {
    signedIn({});
    renderApp('/clients/nope');
    expect(await screen.findByText('Client not found')).toBeTruthy();
  });

  it('shows a receipt to print or send', async () => {
    window.print = vi.fn();
    signedIn({
      'GET /api/v1/bookings/b1': client(),
      'GET /api/v1/studio/profile': { name: 'Lens and Light', phone: '919000000000', address: '', city: 'Chennai', pincode: '600028' },
    });
    renderApp('/clients/b1/receipts/p1');
    expect(await screen.findByRole('heading', { name: 'Receipt 7' })).toBeTruthy();
    expect(screen.getByText('Chennai 600028')).toBeTruthy();
    expect(decodeURIComponent(screen.getByRole('link', { name: 'Send on WhatsApp' }).getAttribute('href')!)).toContain('*Receipt no.* 7');
    press('Print or save as PDF');
    expect(window.print).toHaveBeenCalled();
  });
});

it('the owner allows a staff member to see payments', async () => {
  const member = { id: 'u2', email: 'staff@lens.test', full_name: 'Staff One', role: 'staff', is_active: true, has_password: true, can_see_payments: false };
  const calls = signedIn({ 'GET /api/v1/staff': [member], 'PATCH /api/v1/staff/u2': { ...member, can_see_payments: true } });
  renderApp('/staff');
  fireEvent.click(await screen.findByLabelText('Can see client payments'));
  expect(await screen.findByText('Staff One can now see client payments.')).toBeTruthy();
  expect(callsTo(calls, 'PATCH', '/api/v1/staff/u2')[0].body).toEqual({ can_see_payments: true });
});
