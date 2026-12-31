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

Not built yet: automatic payment reminders, public studio profiles, the studio community.
