import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Field, FormMessage, useSubmit } from '../components/Form';
import { SettingsSection } from '../components/SettingsSection';

interface PaymentSettings { upi_id: string; email_clients: boolean; email_allowed: boolean }

/** Settings › Payments: where clients pay the studio, and automatic reminder emails. */
export function PaymentSettingsPage() {
  const { user } = useAuth();
  const [form, setForm] = useState<PaymentSettings | null>(null);
  const [loadError, setLoadError] = useState('');
  const [saved, setSaved] = useState('');
  const isOwner = user?.role === 'owner';
  useEffect(() => {
    if (isOwner) api<PaymentSettings>('/studio/payments').then(setForm).catch(() => setLoadError('Could not load the payment settings.'));
  }, [isOwner]);
  const submit = useSubmit(async () => {
    setSaved('');
    setForm(await api<PaymentSettings>('/studio/payments', {
      method: 'PATCH', body: { upi_id: form!.upi_id, email_clients: form!.email_clients },
    }));
    setSaved('Payment settings saved.');
  });
  const change = (part: Partial<PaymentSettings>) => { setSaved(''); setForm({ ...form!, ...part }); };

  if (!isOwner) return <FormMessage error="Only the studio owner can change payment settings." />;
  return (
    <>
      <p className="muted settings-intro">How clients pay you, and how PickSnap reminds them.</p>
      <FormMessage error={loadError} />
      {form && (
        <SettingsSection split icon="wallet" title="Payments and reminders"
          description="Clients pay you directly. PickSnap shows your UPI ID and never handles the money.">
          <form onSubmit={submit.onSubmit} noValidate>
            <FormMessage error={submit.error} success={saved} />
            <Field label="UPI ID" name="upi_id" placeholder="yourstudio@okhdfcbank" autoCapitalize="none" spellCheck={false} errors={submit.fields}
              hint="Shown in payment reminders. Check it carefully: clients send money here."
              value={form.upi_id} onChange={(e) => change({ upi_id: e.target.value })} />
            <label className="check">
              <input type="checkbox" checked={form.email_clients} disabled={!form.email_allowed && !form.email_clients}
                onChange={(e) => change({ email_clients: e.target.checked })} />
              <span>Email payment reminders to clients automatically</span>
            </label>
            <p className="muted">
              {form.email_allowed
                ? 'Sent in the morning, 3 days before a payment is due, on the day, and 3 and 7 days after, to clients who have an email address. For everyone else, we email you to send it on WhatsApp.'
                : <>Automatic emails come with the Studio and Pro plans. <Link to="/billing">See plans</Link>. You can still send each reminder on WhatsApp.</>}
            </p>
            <div className="actions"><button type="submit" disabled={submit.busy}>{submit.busy ? 'Saving…' : 'Save payment settings'}</button></div>
          </form>
        </SettingsSection>
      )}
    </>
  );
}
