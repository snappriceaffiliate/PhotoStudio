import { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { FormMessage } from '../components/Form';
import { whatsappLink } from '../share/whatsapp';
import { reminderMessage, rupees, type Client, type ReminderState } from './bookings';

const CHANNELS = { email: 'Emailed', whatsapp: 'Sent on WhatsApp', skipped: 'Skipped' };

/** One client's payment reminders: ask now, pause, and what was sent. */
export function ReminderPanel({ client, reminders, onChange }:
  { client: Client; reminders: ReminderState; onChange: (client: Client) => void }) {
  const { user } = useAuth();
  const [upiId, setUpiId] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    api<{ upi_id: string }>('/studio/payments').then((s) => setUpiId(s.upi_id)).catch(() => undefined);
  }, []);

  async function send(method: 'POST' | 'PATCH', body: object) {
    setError('');
    try {
      onChange(await api<Client>(`/bookings/${client.id}/reminders`, { method, body }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save that. Try again.');
    }
  }
  const { ask } = reminders;

  return (
    <section className="panel" aria-labelledby="reminders-title">
      <h2 id="reminders-title">Payment reminders</h2>
      <FormMessage error={error} />
      {ask ? (
        <p>
          <a className="button whatsapp" target="_blank" rel="noopener noreferrer" onClick={() => send('POST', { channel: 'whatsapp' })}
            href={whatsappLink(reminderMessage({ clientName: client.client_name, studioName: user?.studio?.name ?? '', ask, upiId }), client.phone)}>
            Ask for {rupees(ask.amount)} on WhatsApp
          </a>
        </p>
      ) : (
        <p className="muted">
          {client.money?.plan.length ? 'Nothing to ask for now. The first reminder is suggested 3 days before a payment is due.'
            : 'Plan the payments with dates to get reminders.'}
        </p>
      )}
      <label className="check">
        <input type="checkbox" checked={reminders.paused} onChange={(e) => send('PATCH', { paused: e.target.checked })} />
        <span>Pause reminders for this client</span>
      </label>
      {reminders.sent.length > 0 && (
        <ul className="plain-list">
          {reminders.sent.map((r) => (
            <li key={r.id}>
              {CHANNELS[r.channel]} <span className="muted">{new Date(r.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
