import { useState } from 'react';
import { Link } from 'react-router';
import { api, ApiError } from '../api/client';
import { useConfirm } from '../components/ConfirmDialog';
import { Field, FormMessage, useSubmit } from '../components/Form';
import { formatDay, METHODS, rupees, todayIso, type Client, type Money, type Payment } from './bookings';

interface Props {
  client: Client;
  money: Money;
  payments: Payment[];
  onChange: (client: Client) => void;
}

const STATES = { paid: 'Paid', due: 'Due', overdue: 'Overdue' };

/** The balance, the payment plan and the payments received. */
export function MoneyPanel({ client, money, payments, onChange }: Props) {
  const [open, setOpen] = useState<'' | 'payment' | 'plan'>('');
  const done = (saved: Client) => { onChange(saved); setOpen(''); };

  if (money.price === null) {
    return (
      <section className="panel" aria-labelledby="money-title">
        <h2 id="money-title">Payments</h2>
        <p className="muted">Add the total price with Edit. You can then record the advance and plan the remaining payments.</p>
      </section>
    );
  }
  return (
    <section className="panel money-panel" aria-labelledby="money-title">
      <h2 id="money-title">Payments</h2>
      <p className="big-number">{money.balance ? rupees(money.balance) : 'Paid in full'} {money.balance > 0 && <span>left to pay</span>}</p>
      <div className="meter" aria-hidden="true"><span style={{ width: `${(money.paid / money.price) * 100}%` }} /></div>
      <p className="muted">{rupees(money.paid)} received of {rupees(money.price)}</p>
      {money.overdue > 0 && <p className="late">{rupees(money.overdue)} is overdue.</p>}

      {open === '' && (
        <div className="actions">
          {money.balance > 0 && <button onClick={() => setOpen('payment')}>Record payment</button>}
          <button className="secondary" onClick={() => setOpen('plan')}>{money.plan.length ? 'Change plan' : 'Plan payments'}</button>
        </div>
      )}
      {open === 'payment' && <PaymentForm client={client} money={money} onSaved={done} onCancel={() => setOpen('')} />}
      {open === 'plan' && <PlanForm client={client} money={money} onSaved={done} onCancel={() => setOpen('')} />}

      {open !== 'plan' && money.plan.length > 0 && (
        <>
          <h3>Plan</h3>
          <ul className="money-list">
            {money.plan.map((p) => (
              <li key={p.id}>
                <span><strong>{p.label}</strong><span className="muted">{formatDay(p.due_on)}</span></span>
                <span className={`status pay-${p.state}`}>{STATES[p.state]}</span>
                <span className="amount">
                  {rupees(p.amount)}
                  {p.remaining > 0 && p.remaining < p.amount && <span className="muted">{rupees(p.remaining)} left</span>}
                </span>
              </li>
            ))}
          </ul>
          {money.unplanned > 0 && <p className="muted">{rupees(money.unplanned)} of the total has no due date yet.</p>}
        </>
      )}
      <Received client={client} payments={payments} onChange={onChange} />
    </section>
  );
}

function Received({ client, payments, onChange }: Pick<Props, 'client' | 'payments' | 'onChange'>) {
  const confirm = useConfirm();
  const [error, setError] = useState('');
  if (!payments.length) return null;

  async function cancel(p: Payment) {
    if (!(await confirm({
      title: `Cancel receipt ${p.receipt_no}?`,
      message: `Use this when ${rupees(p.amount)} was recorded by mistake. It stays in the list as cancelled and is added back to the balance.`,
      confirmLabel: 'Cancel receipt', cancelLabel: 'Keep it', danger: true,
    }))) return;
    setError('');
    try {
      onChange(await api<Client>(`/bookings/${client.id}/payments/${p.id}/cancel`, { method: 'POST' }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not cancel that receipt. Try again.');
    }
  }

  return (
    <>
      <h3>Received</h3>
      <FormMessage error={error} />
      <ul className="money-list">
        {payments.map((p) => (
          <li key={p.id} className={p.cancelled_at ? 'cancelled' : undefined}>
            <span>
              <strong>{formatDay(p.received_on)}</strong>
              <span className="muted">{METHODS[p.method]}{p.note && `, ${p.note}`}</span>
            </span>
            {p.cancelled_at ? <span className="status">Cancelled</span> : (
              <span className="money-actions">
                <Link to={`/clients/${client.id}/receipts/${p.id}`}>Receipt {p.receipt_no}</Link>
                <button type="button" className="link danger" aria-label={`Cancel receipt ${p.receipt_no}`} onClick={() => cancel(p)}>Cancel</button>
              </span>
            )}
            <span className="amount">{rupees(p.amount)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

interface FormProps { client: Client; money: Money; onSaved: (client: Client) => void; onCancel: () => void }

function PaymentForm({ client, money, onSaved, onCancel }: FormProps) {
  const [form, setForm] = useState({
    amount: money.next_due ? String(money.next_due.amount) : '', received_on: todayIso(), method: 'upi', note: '',
  });
  const submit = useSubmit(async () => onSaved(await api<Client>(`/bookings/${client.id}/payments`, {
    method: 'POST', body: { ...form, amount: form.amount ? Number(form.amount) : null },
  })));
  return (
    <form className="money-form" onSubmit={submit.onSubmit} noValidate>
      <FormMessage error={submit.error} />
      <div className="row">
        <Field label="Amount received (₹)" name="amount" type="number" min={1} step={1} inputMode="numeric" autoFocus errors={submit.fields}
          value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        <Field label="Date" name="received_on" type="date" max={todayIso()} errors={submit.fields}
          value={form.received_on} onChange={(e) => setForm({ ...form, received_on: e.target.value })} />
        <div className="field">
          <label htmlFor="field-method">Paid by</label>
          <select id="field-method" name="method" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
            {Object.entries(METHODS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        <Field label="Note" name="note" placeholder="UPI reference, or who paid" maxLength={200} errors={submit.fields}
          value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
      </div>
      <div className="actions">
        <button type="submit" disabled={submit.busy}>{submit.busy ? 'Saving…' : 'Save payment'}</button>
        <button type="button" className="secondary" onClick={onCancel}>Close</button>
      </div>
    </form>
  );
}

function PlanForm({ client, money, onSaved, onCancel }: FormProps) {
  const [rows, setRows] = useState(money.plan.length
    ? money.plan.map((p) => ({ label: p.label, amount: String(p.amount), due_on: p.due_on }))
    : [{ label: 'Advance', amount: '', due_on: '' }, { label: 'Before the wedding', amount: '', due_on: '' }, { label: 'On delivery', amount: '', due_on: '' }]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const change = (i: number, part: Partial<(typeof rows)[number]>) => setRows(rows.map((r, n) => (n === i ? { ...r, ...part } : r)));
  const used = rows.filter((r) => r.amount || r.due_on);
  const left = money.price! - rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  async function save() {
    if (used.some((r) => !r.label.trim() || !(Number(r.amount) > 0) || !r.due_on)) {
      setError('Give each payment a name, an amount and a date.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      onSaved(await api<Client>(`/bookings/${client.id}/plan`, {
        method: 'PUT', body: { plan: used.map((r) => ({ label: r.label.trim(), amount: Number(r.amount), due_on: r.due_on })) },
      }));
    } catch (err) {
      setError(err instanceof ApiError && err.message && !err.message.startsWith('Request failed') ? err.message : 'Check the amounts and dates, then try again. Amounts must be whole rupees.');
      setBusy(false);
    }
  }

  return (
    <form className="money-form" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <FormMessage error={error} />
      {rows.map((r, i) => (
        <div className="function-row" key={i}>
          <input className="text" aria-label={`Payment ${i + 1} name`} maxLength={120} value={r.label} onChange={(e) => change(i, { label: e.target.value })} />
          <input className="text" aria-label={`Payment ${i + 1} amount in rupees`} type="number" min={1} step={1} inputMode="numeric" placeholder="Amount (₹)"
            value={r.amount} onChange={(e) => change(i, { amount: e.target.value })} />
          <input className="text" aria-label={`Payment ${i + 1} due date`} type="date" value={r.due_on} onChange={(e) => change(i, { due_on: e.target.value })} />
          <button type="button" className="link danger" aria-label={`Remove payment ${i + 1}`} onClick={() => setRows(rows.filter((_, n) => n !== i))}>Remove</button>
        </div>
      ))}
      {rows.length < 24 && <button type="button" className="link" onClick={() => setRows([...rows, { label: '', amount: '', due_on: '' }])}>Add a payment</button>}
      <p className={left < 0 ? 'late' : 'muted'} role="status">
        {left === 0 ? 'The plan covers the full price.' : left > 0 ? `${rupees(left)} still to plan.` : `${rupees(-left)} more than the total price.`}
      </p>
      <div className="actions">
        <button type="submit" disabled={busy || left < 0}>{busy ? 'Saving…' : 'Save plan'}</button>
        <button type="button" className="secondary" onClick={onCancel}>Close</button>
      </div>
    </form>
  );
}
