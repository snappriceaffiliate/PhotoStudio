# Clients, bookings and payments

One booking per wedding or shoot, at `/clients`. Code: `backend/apps/bookings`, `frontend/src/clients`.

- **Status** is the further on of what the studio set and what the linked photo event shows
  (shared with the client, selection submitted). See `money.stage_of`. Deleting the event keeps
  the status it had reached (`signals.py`).
- **Money** is in whole rupees and is only a record; PickSnap never handles it. Payments fill the
  payment plan in date order (`money.summarise`), so there is no matching to do by hand.
- **Payments are cancelled, not deleted.** Receipt numbers run per studio and are never reused.
- **Staff see no amounts** until the owner ticks "Can see client payments" on the Staff page
  (`User.can_see_payments`). The API leaves the amounts out; hiding is not done in the browser.
- Receipts are payment receipts, not GST invoices.

## Payment reminders

Rules: `backend/apps/bookings/reminders.py`; daily job: `tasks.py` (10:15 in India).

- Due 3 days before a payment's date, on the day, and 3 and 7 days after. Everything owed goes
  in one message. Sending, skipping or emailing a step marks it done (`PaymentReminder`).
- **Client emails are off** until the owner turns them on in Settings, Payments. They need a
  confirmed owner email and a plan with `payment_reminders` (Studio, Pro and the trial).
- The job emails only steps reached today or yesterday, so old dues never go out in a burst.
  At most 50 client emails a day per studio. Replies go to the studio's contact email.
- WhatsApp is one tap from the studio's own number. Fully automatic WhatsApp needs a Meta
  Business account and approved templates.
- Only the owner can change the UPI ID, and each change is in the audit log.

## Public studio page

Code: `backend/apps/showcase/` and `frontend/src/studio-page/`. Address: `/s/<slug>`.

- A draft until the owner publishes it (Settings, Public page). Publishing needs one photo, a
  confirmed email and a running plan. When the plan lapses or the studio is made inactive,
  visitors get "not available".
- Every plan has it. The logo and colour show only on plans with a custom theme.
- Photos: up to 20, stored as WebP with a 1200x630 JPEG beside each for link previews.
  `/api/v1/public/studios/<slug>/preview.jpg` is the lasting address WhatsApp reads.
- An enquiry becomes a client at the Enquiry stage (`Booking.source = "page"`) and is emailed to
  the owner. Limits: 20 an hour per internet address, 40 a day per studio, and a hidden box that
  catches programs.
- The street address, PIN code and contact email are never sent to visitors.
- To take a page down as platform staff, make the studio inactive in the admin.

Not built yet: automatic WhatsApp, the studio community.
