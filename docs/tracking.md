# Tracking dashboard

`/admin/tracking/` shows the state of the whole platform on one page. Only superusers can open it,
after the admin login with the authenticator code. The admin home page links to it.

| Part | Where the numbers come from | How fresh |
|---|---|---|
| Server: processor, memory, disk | `/proc` and the disk, read inside the web container | when the page opens; history every hour, kept 30 days |
| Database, background jobs, app use, income, studios | PostgreSQL | when the page opens |
| Stored files | a listing of the whole bucket | every 6 hours, or press **Measure now** |
| Cloudflare R2 requests and buckets | Cloudflare's GraphQL Analytics API | every 6 hours, or press **Measure now** |
| Costs | your own entries, plus R2 and payment fees worked out from use | when the page opens |

## Set it up

1. **Costs.** Press **Edit costs** and add each bill: server, domain, email and anything else. Yearly
   bills are divided by 12, and the dashboard reminds you 14 days before a renewal date.
2. **Prices and warnings.** Check the dollar rate and Razorpay's fee, and set a monthly budget if you
   want one. The R2 prices were read from <https://developers.cloudflare.com/r2/pricing/> on
   30 December 2026. Storage goes from $0.015 to $0.0185 per GB on 15 March 2027 for accounts opened
   before 2027: change it here on that day.
3. **Cloudflare.** In the Cloudflare dashboard create an API token with one permission,
   *Account Analytics: Read*, limited to your account. Put it in `deploy/.env.production` as
   `CLOUDFLARE_API_TOKEN=...` and deploy again. The account ID is taken from `S3_ENDPOINT_INTERNAL`.
   Never reuse the storage keys or a token that can change anything.
4. **Backups.** `deploy/backup.sh` tells the dashboard when a backup finishes. Nothing to set up if
   the nightly backup is already scheduled.

## What is an estimate

- The month's cost assumes use continues at the pace so far. Cloudflare's invoice is the real figure.
- Monthly income adds up the plan prices of active studios. "Received this month" adds up the
  payments Razorpay reported.
- Cloudflare's totals cover every bucket in the account, because the free allowance is shared.
- picksnap.in does not run through Cloudflare's network, so there is no website traffic to show.
