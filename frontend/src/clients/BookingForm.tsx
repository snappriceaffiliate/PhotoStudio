import { useState } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Field, FormMessage, useSubmit } from '../components/Form';
import type { Client, WeddingFunction } from './bookings';

const SUGGESTED = ['Engagement', 'Haldi', 'Muhurtham', 'Reception', 'Pre-wedding shoot'];
const blank = (): WeddingFunction => ({ name: '', date: null, venue: '' });

/** Add a client, or edit one. Phone numbers are edited as typed, with a + for saved ones. */
export function BookingForm({ client, onSaved, onCancel }:
  { client?: Client; onSaved: (client: Client) => void; onCancel: () => void }) {
  const { user } = useAuth();
  const typed = (digits?: string) => (digits ? `+${digits}` : '');
  const [form, setForm] = useState({
    client_name: client?.client_name ?? '',
    phone: typed(client?.phone),
    other_phone: typed(client?.other_phone),
    email: client?.email ?? '',
    package: client?.package ?? '',
    price: client?.money?.price ? String(client.money.price) : '',
    notes: client?.notes ?? '',
    stage: 'booked',
  });
  const [functions, setFunctions] = useState<WeddingFunction[]>(client?.functions.length ? client.functions : [blank()]);
  const set = (change: Partial<typeof form>) => setForm({ ...form, ...change });
  const change = (i: number, part: Partial<WeddingFunction>) =>
    setFunctions(functions.map((f, n) => (n === i ? { ...f, ...part } : f)));
  const unnamed = functions.some((f) => !f.name.trim() && (f.date || f.venue.trim()));

  const submit = useSubmit(async () => {
    const { price, stage, ...rest } = form;
    onSaved(await api<Client>(client ? `/bookings/${client.id}` : '/bookings', {
      method: client ? 'PATCH' : 'POST',
      body: {
        ...rest,
        ...(user?.sees_payments ? { price: price ? Number(price) : null } : {}),
        ...(client ? {} : { stage }),
        functions: functions.filter((f) => f.name.trim())
          .map((f) => ({ name: f.name.trim(), date: f.date || null, venue: f.venue.trim() })),
      },
    }));
  });

  return (
    <form className="panel" onSubmit={submit.onSubmit} noValidate>
      <h2>{client ? 'Edit client' : 'New client'}</h2>
      <FormMessage error={submit.error} />
      <div className="row">
        <Field label="Client or couple" name="client_name" required placeholder="Priya and Arun" errors={submit.fields}
          value={form.client_name} onChange={(e) => set({ client_name: e.target.value })} />
        <Field label="WhatsApp number" name="phone" type="tel" placeholder="98765 43210" errors={submit.fields}
          value={form.phone} onChange={(e) => set({ phone: e.target.value })} />
        <Field label="Another number" name="other_phone" type="tel" errors={submit.fields}
          value={form.other_phone} onChange={(e) => set({ other_phone: e.target.value })} />
      </div>

      <fieldset className="functions">
        <legend>Functions</legend>
        <datalist id="function-names">{SUGGESTED.map((n) => <option key={n} value={n} />)}</datalist>
        {functions.map((f, i) => (
          <div className="function-row" key={i}>
            <input className="text" aria-label={`Function ${i + 1} name`} placeholder="Muhurtham" list="function-names" maxLength={120}
              value={f.name} onChange={(e) => change(i, { name: e.target.value })} />
            <input className="text" aria-label={`Function ${i + 1} date`} type="date"
              value={f.date ?? ''} onChange={(e) => change(i, { date: e.target.value || null })} />
            <input className="text" aria-label={`Function ${i + 1} venue`} placeholder="Venue" maxLength={200}
              value={f.venue} onChange={(e) => change(i, { venue: e.target.value })} />
            <button type="button" className="link danger" aria-label={`Remove function ${i + 1}`}
              onClick={() => setFunctions(functions.filter((_, n) => n !== i))}>Remove</button>
          </div>
        ))}
        {unnamed && <p className="field-error">Give each function a name, for example Reception.</p>}
        {functions.length < 20 && (
          <button type="button" className="link" onClick={() => setFunctions([...functions, blank()])}>Add a function</button>
        )}
      </fieldset>

      <div className="row">
        <Field label="Package" name="package" placeholder="Candid + traditional, 1 album" errors={submit.fields}
          value={form.package} onChange={(e) => set({ package: e.target.value })} />
        {user?.sees_payments && (
          <Field label="Total price (₹)" name="price" type="number" min={1} step={1} inputMode="numeric" errors={submit.fields}
            hint="You can add this later." value={form.price} onChange={(e) => set({ price: e.target.value })} />
        )}
        <Field label="Email" name="email" type="email" errors={submit.fields}
          value={form.email} onChange={(e) => set({ email: e.target.value })} />
        {!client && (
          <div className="field">
            <label htmlFor="field-stage">Status</label>
            <select id="field-stage" name="stage" value={form.stage} onChange={(e) => set({ stage: e.target.value })}>
              <option value="enquiry">Enquiry, not confirmed yet</option>
              <option value="booked">Booked</option>
            </select>
          </div>
        )}
      </div>
      <div className="field">
        <label htmlFor="field-notes">Notes</label>
        <textarea id="field-notes" name="notes" className="text" rows={3} maxLength={3000}
          value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
      </div>
      <div className="actions">
        <button type="submit" disabled={submit.busy || unnamed}>
          {submit.busy ? 'Saving…' : client ? 'Save changes' : 'Add client'}
        </button>
        <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
