# Google Reviews Sync Health — Activation & Operations Guide

This guide explains the Google reviews sync health system in plain English, how to apply and activate it in production when approved, how to inspect it, and how to roll it back.

## What each piece does

1. **Daily sync (`run_google_reviews_sync`)** — Runs once a day at 10:00 AM America/Chicago (scheduled at 15:00 and 16:00 UTC; an internal Chicago-hour guard ensures only the 10:00 AM Chicago run acts across DST changes). Posts to `POST /api/cron/sync-google-reviews` with `x-cron-secret` and records the `pg_net` request id so duplicate runs on the same Chicago day cannot post twice.
2. **Daily health check (`check_google_reviews_health`)** — Runs at 10:30 AM America/Chicago (15:30 and 16:30 UTC, same hour guard). Checks whether today's sync succeeded, checks how close we are to Google's 30-day cache retention deadline (`deadline_7d`, `deadline_3d`, `deadline_1d`, `hidden`), logs deduplicated alert rows into `public.google_reviews_alert_log`, triggers alert delivery, and updates the `health` heartbeat only if the health check succeeded.
3. **Hourly expiry + alert delivery (`run_google_reviews_hourly`)** — Runs every hour at `:05` (no hour guard). First runs the existing `public.expire_stale_google_reviews()` unchanged (database-only, no website dependency) so reviews older than 30 days are always deleted. Then runs `process_google_reviews_alerts()` in an isolated block so delivery issues never block or undo expiry. Delivery runs hourly because `pg_net` response rows are only retained for 6 hours.
4. **Homepage fallback link (`GoogleReviewsSection`)** — If fresh reviews are unavailable (expired past 30 days, zero featured reviews, or a database error), the homepage hides the review cards and rating and renders a minimal, centered plain text link: `"Read our reviews on Google"` (using `GOOGLE_BUSINESS_PROFILE_LISTING_URL`). If that URL is unset, nothing renders.
5. **External heartbeat check route (`/api/cron/google-reviews-heartbeat-check`)** — A Next.js route (`GET` and `POST`, protected by `CRON_GOOGLE_REVIEWS_HEARTBEAT_SECRET`) that checks whether the `health` heartbeat in `public.google_reviews_job_heartbeat` is missing or older than 26 hours. If stale, it logs a `heartbeat_stale:<YYYY-MM-DD>` alert and sends an email via Resend. Not scheduled in `vercel.json` yet.

## The 30-day rule

Google Business Profile content policy limits temporary caching of review content to 30 days.
- The hourly expiry job only calls the existing `public.expire_stale_google_reviews()`, which deletes cached rows whose `last_seen_at` is older than 30 days.
- The public homepage views also hide review cards and overall rating 30 days after `last_successful_sync_at` / `last_seen_at`, even before the hourly cleanup runs.
- When reviews hide, the homepage falls back to the plain `"Read our reviews on Google"` link.

## Production apply (migration only, before scheduling)

The database change is a single additive migration file:
`supabase/migrations/20261204200000_google_reviews_sync_health.sql`.

Do not apply without explicit owner sign-off. Confirm the linked project is production (`numabqpfnigejtdwpxng`).

1. **Read-only preflight:**
   - Run `supabase migration list --linked` and verify only `20261204200000_google_reviews_sync_health.sql` is pending.
   - Run read-only SQL on production to confirm the three existing `cron.job` entries are unchanged and no new jobs exist (never select `command`):
     ```sql
     select jobid, jobname, schedule, active
     from cron.job
     order by jobname;
     ```
2. **Dry-run, then apply that one file only:**
   - Run `supabase db push --linked --dry-run` first and confirm only `20261204200000_google_reviews_sync_health.sql` is listed.
   - Under explicit owner sign-off, run `supabase db push --linked`.
3. **Read-only postcheck (immediately after apply, before scheduling):**
   ```sql
   -- 3 new tables exist with RLS enabled
   select c.relname, c.relrowsecurity
   from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname in (
       'google_reviews_alert_log',
       'google_reviews_job_heartbeat',
       'google_reviews_job_requests'
     )
   order by c.relname;

   -- 5 new functions exist and EXECUTE is NOT granted to anon, authenticated, service_role, or public
   select
     p.proname,
     has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
     has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_exec,
     has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_exec,
     has_function_privilege('public', p.oid, 'EXECUTE') as public_exec
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in (
       'google_reviews_chicago_hour',
       'run_google_reviews_sync',
       'process_google_reviews_alerts',
       'check_google_reviews_health',
       'run_google_reviews_hourly'
     )
   order by p.proname;

   -- cron.job unchanged: 3 existing jobs only, no new schedules yet
   select jobid, jobname, schedule, active
   from cron.job
   order by jobname;
   ```

## Ordered production activation steps

Do not run any step without explicit owner approval. Confirm the target Supabase project is production (`numabqpfnigejtdwpxng`) before running any SQL.

1. **Apply the migration on production** following the "Production apply" section above.
2. **Add Vault secrets in production (by name only — never commit values):**
   - `google_reviews_sync_url` — full production URL for `POST /api/cron/sync-google-reviews`
   - `google_reviews_sync_secret` — same value as Vercel env `CRON_GOOGLE_REVIEWS_SYNC_SECRET`
   - `google_reviews_alert_resend_api_key` — Resend API key for alert emails
   - `google_reviews_alert_recipient` — **OWNER MUST CONFIRM** the alert email address before setting (do NOT reuse the admin login email or `QUOTE_NOTIFICATION_EMAILS` without explicit confirmation)
   - `google_reviews_alert_from` — verified sender address (e.g. `CleanPerfecto <notifications@cleanperfecto.com>`)
3. **Set Vercel production environment variables:**
   - `GOOGLE_REVIEWS_ALERT_EMAIL` — same confirmed alert email address as `google_reviews_alert_recipient`
   - `CRON_GOOGLE_REVIEWS_HEARTBEAT_SECRET` — new random secret, distinct from all other cron secrets
   - `GOOGLE_BUSINESS_PROFILE_LISTING_URL` — public Google listing URL (if not already set)
4. **Schedule the three pg_cron jobs** using `docs/google-reviews-sync-health-production.sql`:
   - `google-reviews-sync` (`0 15,16 * * *`)
   - `google-reviews-health` (`30 15,16 * * *`)
   - `google-reviews-expiry` (`5 * * * *`)
5. **Verify the next day** using the read-only queries below (confirm `sync`, `health`, `expiry`, and `alert_delivery` heartbeats updated and no unexpected alerts exist).
6. **Optional, separate step later (do NOT register now):** Register a Vercel Cron job calling `GET /api/cron/google-reviews-heartbeat-check`. Note: Vercel Cron only sends `Authorization: Bearer` using the environment variable literally named `CRON_SECRET`, so before registering that cron either set `CRON_SECRET` to the same value as `CRON_GOOGLE_REVIEWS_HEARTBEAT_SECRET` or extend the route in a separate approved change.

## What happens if no alert recipient is configured

- In Postgres (`process_google_reviews_alerts`): if any of `google_reviews_alert_resend_api_key`, `google_reviews_alert_recipient`, or `google_reviews_alert_from` is missing or blank, delivery is disabled (`delivery_disabled`). Alert rows are still inserted into `public.google_reviews_alert_log` as `pending`, `attempts` is not incremented, and no email is sent.
- In the Next.js heartbeat route: if `GOOGLE_REVIEWS_ALERT_EMAIL` is unset, the stale alert row is still logged as `pending`, nothing is sent, and the route returns `{ ok: true, stale: true, delivery: "disabled" }`.
- **If delivery is enabled later:** only `pending` alerts newer than 48 hours are mailed (older never-delivered `pending` alerts are marked `failed` / `expired_undelivered`, while already-`failed` alerts keep their real `last_error`). `heartbeat_stale` alerts are delivered **only** by the Next.js heartbeat route — `process_google_reviews_alerts` never sends or expires them.

## Resend idempotency note

Every alert send passes `Idempotency-Key: <alert_key>` (stable per alert across retries). Resend retains idempotency keys for 24 hours, so retries within 24 hours cannot duplicate an email; in rare cases where a retry occurs more than 24 hours after an earlier attempt, Resend could deliver a duplicate email. Never-delivered `pending` alerts older than 48 hours are marked `failed` (`expired_undelivered`) so stale alerts are not mailed later.

## Read-only status queries

```sql
-- Job heartbeats
select job_name, last_run_at, last_success_at, last_status, last_detail, updated_at
from public.google_reviews_job_heartbeat
order by job_name;

-- Recent alerts
select alert_key, alert_type, delivery_state, attempts, last_error, provider_message_id, sent_at, created_at
from public.google_reviews_alert_log
order by created_at desc
limit 20;

-- Recent sync HTTP requests
select job_name, run_local_date, request_id, http_status, outcome, created_at, resolved_at
from public.google_reviews_job_requests
order by created_at desc
limit 14;

-- Scheduled jobs (never select `command`)
select jobid, jobname, schedule, active
from cron.job
order by jobname;
```

## Exact production rollback

Run in this exact order (never touch the three existing cron jobs or any existing tables/functions):

1. **Unschedule the three new pg_cron jobs:**
   ```sql
   select cron.unschedule(jobid)
   from cron.job
   where jobname in (
     'google-reviews-sync',
     'google-reviews-health',
     'google-reviews-expiry'
   );
   ```
2. **Optional — full removal of new DB objects (only AFTER step 1 unscheduling; never touches existing objects):**
   ```sql
   -- drop function if exists public.run_google_reviews_hourly(timestamptz);
   -- drop function if exists public.check_google_reviews_health(timestamptz);
   -- drop function if exists public.process_google_reviews_alerts(timestamptz);
   -- drop function if exists public.run_google_reviews_sync(timestamptz);
   -- drop function if exists public.google_reviews_chicago_hour(timestamptz);
   -- drop table if exists public.google_reviews_job_requests;
   -- drop table if exists public.google_reviews_job_heartbeat;
   -- drop table if exists public.google_reviews_alert_log;
   ```
   *(Because migration `20261204200000_google_reviews_sync_health.sql` is purely additive, leaving these tables and functions in place after step 1 is also safe.)*
3. **Vercel app rollback:** Roll back to the previous Vercel production deployment.
4. **Delete Vault secrets by name (if they were created):**
   - `google_reviews_sync_url`
   - `google_reviews_sync_secret`
   - `google_reviews_alert_resend_api_key`
   - `google_reviews_alert_recipient`
   - `google_reviews_alert_from`
5. **Remove Vercel production environment variables (if they were created):**
   - `GOOGLE_REVIEWS_ALERT_EMAIL`
   - `CRON_GOOGLE_REVIEWS_HEARTBEAT_SECRET`

## Preview environment note

- No cron jobs exist on Preview (`pitvmtsenkcuapixrilg`), and none are created by this work.
- Preview currently holds 18 old cached review rows (last seen `2026-10-31`) which are **not** touched by this work.
- Verification on Preview uses `docs/google-reviews-sync-health-preview-verify.sql`, which runs inside a rolled-back transaction so nothing persists.

## Separate investigation: existing jobs return HTTP 500

> **Note — NOT part of this release.** The three existing production cron jobs (`cleanperfecto-notification-dispatch`, `retry_stuck_webhook_events`, `cleanup-rate-limit-buckets`) are **not** modified by this work.

During the audit on 2026-12-04, about 13 of 144 `pg_net` responses (~9%) over the previous 6 hours (between `14:05` and `19:25` UTC) from the two existing `*/5` jobs (`cleanperfecto-notification-dispatch` and `retry_stuck_webhook_events`) returned **HTTP 500 with an empty body**, while `cron.job_run_details` reported all runs as `succeeded`.

- The root cause is currently unknown, and it is not yet known which of the two `*/5` jobs produced those 500s.
- Suggested read-only next steps (separate follow-up):
  1. Inspect Vercel runtime logs for `/api/cron/dispatch-notifications` and `/api/cron/retry-stuck-webhook-events` around `14:05–19:25 UTC` on `2026-12-04`.
  2. Consider adding `pg_net` response status logging for those two jobs in a future, separately approved change.
