import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { FormMessage } from '../components/Form';
import { formatPhone, whatsappLink } from '../share/whatsapp';
import { formatDay, reminderMessage, rupees, type Ask } from './bookings';

interface DuePayment extends Ask { id: string; client_name: string; phone: string }

/** On the Reminders page: clients to ask for a payment, one tap each. */
export function PaymentReminders() {
  const { user } = useAuth();
  const [data, setData] = useState<{ upi_id: string; results: DuePayment[] } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(() => {
    api<{ upi_id: string; results: DuePayment[] }>('/bookings/reminders').then(setData)
      .catch(() => setError('Could not load the payment reminders.'));
  }, []);
  useEffect(load, [load]);

  async function answer(r: DuePayment, channel: 'whatsapp' | 'skipped') {
    setError('');
    try {
      await api(`/bookings/${r.id}/reminders`, { method: 'POST', body: { channel } });
      setNotice(channel === 'whatsapp' ? `Payment reminder for ${r.client_name} marked as sent.` : `Skipped this reminder for ${r.client_name}.`);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save that. Try again.');
    }
  }

  return (
    <section aria-labelledby="payment-reminders">
      <h2 id="payment-reminders" className="reminder-title">Payments</h2>
      <p className="muted">
        Suggested 3 days before a payment is due, on the day, and 3 and 7 days after. They stop once you record the payment.
      </p>
      <FormMessage error={error} success={notice} />
      {data && !data.upi_id && data.results.length > 0 && user?.role === 'owner' && (
        <p className="warning"><Link to="/settings/payments">Add your UPI ID</Link> so clients see where to pay.</p>
      )}
      {data?.results.length === 0 && <p className="muted reminder-none">No payment reminders to send.</p>}
      <ul className="reminder-list">
        {data?.results.map((r) => (
          <li key={r.id} className="panel reminder">
            <div>
              <h3><Link to={`/clients/${r.id}`}>{r.client_name}</Link></h3>
              <p className={r.overdue ? 'late' : 'muted'}>
                {rupees(r.amount)} {r.overdue ? `overdue since ${formatDay(r.lines[0].due_on)}` : `due ${formatDay(r.lines[0].due_on)}`}
              </p>
            </div>
            <div className="actions">
              <a className="button whatsapp" target="_blank" rel="noopener noreferrer" onClick={() => answer(r, 'whatsapp')}
                href={whatsappLink(reminderMessage({ clientName: r.client_name, studioName: user?.studio?.name ?? '', ask: r, upiId: data.upi_id }), r.phone)}>
                {r.phone ? `Send on WhatsApp to ${formatPhone(r.phone)}` : 'Send on WhatsApp'}
              </a>
              <button type="button" className="link" onClick={() => answer(r, 'skipped')}>Skip this one</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
