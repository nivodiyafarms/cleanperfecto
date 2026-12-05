# Google reviews — simple daily sync (one pg_cron job)

Runs the existing `POST /api/cron/sync-google-reviews` route once a day at
10:00 AM America/Chicago. This is a **manual, per-environment** step: no
migration installs it, and nothing here is applied by merging a PR.
Each step below needs its own explicit owner approval. Never paste a real
secret into this file, a PR, a chat or a log.

For credentials/config of the sync itself see `docs/google-reviews-activation.md`.

## What it is

- ONE job named `google-reviews-daily-sync`, schedule `0 15,16 * * *` (UTC;
  pg_cron is UTC-only). 10 AM CDT = 15:00 UTC, 10 AM CST = 16:00 UTC.
  Both slots fire daily; an inline Chicago-hour guard makes exactly one act.
- No new function, table or migration. The guard is a plain `WHERE` on the
  cron command's `SELECT`.
- If either Vault secret is missing the job does nothing.
- Must call the **www** host: the apex `cleanperfecto.com` 308-redirects and
  pg_net does not follow POST redirects.

| Item | Where | Name |
|---|---|---|
| Sync URL | Supabase Vault | `google_reviews_sync_url` = `https://www.cleanperfecto.com/api/cron/sync-google-reviews` |
| Sync secret | Supabase Vault | `google_reviews_sync_secret` — must equal Vercel `CRON_GOOGLE_REVIEWS_SYNC_SECRET` |
| App-side secret | Vercel (sensitive) | `CRON_GOOGLE_REVIEWS_SYNC_SECRET` |

The owner supplies the real secret value (or pastes it in the Supabase Vault UI).

## 0. Pre-check (read-only)

```sql
-- Record this output. The three existing jobs must be identical after activation.
select jobid, jobname, schedule, active, md5(command) as cmd_md5
from cron.job order by jobname;

select md5(string_agg(jobid||'|'||jobname||'|'||schedule||'|'||active::text||'|'||md5(command)||'|'||coalesce(username,'')||'|'||database, ';' order by jobname)) as three_existing_jobs_md5
from cron.job
where jobname in ('cleanperfecto-notification-dispatch','retry_stuck_webhook_events','cleanup-rate-limit-buckets');
```

## 1. Create the two Vault secrets (idempotent; placeholders only)

```sql
do $$
declare v_id uuid;
begin
  select id into v_id from vault.secrets where name = 'google_reviews_sync_url';
  if v_id is null then
    perform vault.create_secret('https://www.cleanperfecto.com/api/cron/sync-google-reviews', 'google_reviews_sync_url', 'Google reviews daily sync endpoint');
  else
    perform vault.update_secret(v_id, 'https://www.cleanperfecto.com/api/cron/sync-google-reviews', 'google_reviews_sync_url', 'Google reviews daily sync endpoint');
  end if;

  select id into v_id from vault.secrets where name = 'google_reviews_sync_secret';
  if v_id is null then
    perform vault.create_secret('<<PASTE_CRON_GOOGLE_REVIEWS_SYNC_SECRET>>', 'google_reviews_sync_secret', 'Google reviews sync x-cron-secret');
  else
    perform vault.update_secret(v_id, '<<PASTE_CRON_GOOGLE_REVIEWS_SYNC_SECRET>>', 'google_reviews_sync_secret', 'Google reviews sync x-cron-secret');
  end if;
end $$;
```

### Confirm BOTH secrets exist before scheduling (names and lengths only, no values)

```sql
select name, length(decrypted_secret) as len, decrypted_secret like '<<%' as still_placeholder
from vault.decrypted_secrets
where name in ('google_reviews_sync_url','google_reviews_sync_secret')
order by name;
-- Expect exactly 2 rows, both still_placeholder = false, url len 58. Do not schedule otherwise.
```

## 2. Schedule the job (re-running updates the same job; never creates a second)

```sql
select cron.schedule(
  'google-reviews-daily-sync',
  '0 15,16 * * *',
  $cmd$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'google_reviews_sync_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'google_reviews_sync_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  ) as request_id
  where extract(hour from now() at time zone 'America/Chicago') = 10
    and exists (select 1 from vault.decrypted_secrets where name = 'google_reviews_sync_url')
    and exists (select 1 from vault.decrypted_secrets where name = 'google_reviews_sync_secret')
  $cmd$
);
```

Post-check: exactly one `google-reviews-daily-sync` row in `cron.job` (active), and
`three_existing_jobs_md5` from step 0 is unchanged.

## 3. Checking a run — HTTP 200 is NOT proof of success

The route returns HTTP 200 for "Google credentials not configured" and for a
failed Google fetch. A run is successful only if BOTH are true:

1. the response body has `"configured": true` and `"outcome": "synced"`
   (not `fetch_failed`, `superseded`, or `configured: false`), and
2. `last_successful_sync_at` moved forward past its value before the run.

```sql
-- Record last_successful_sync_at BEFORE a manual test / before the first run.
select last_successful_sync_at at time zone 'America/Chicago' as last_success_ct,
       last_sync_attempt_at  at time zone 'America/Chicago' as last_attempt_ct,
       last_sync_error, overall_rating, total_review_count
from google_business_profile_sync_state;

-- Response of the HTTP call (pg_net keeps these only ~6 hours; no secrets in the body).
select id, status_code, timed_out, error_msg,
       created at time zone 'America/Chicago' as created_ct,
       case when content like '{%' then content::jsonb ->> 'configured' end as configured,
       case when content like '{%' then content::jsonb ->> 'outcome'    end as outcome,
       left(content, 300) as body_start
from net._http_response order by created desc limit 5;

-- cron.job_run_details only says whether pg_cron fired. It says "succeeded"
-- even for an HTTP 401/500 and for the off-hour slot that does nothing.
select start_time at time zone 'America/Chicago' as start_ct, status, return_message
from cron.job_run_details
where jobid = (select jobid from cron.job where jobname = 'google-reviews-daily-sync')
order by start_time desc limit 4;
```

Per day there are 2 cron rows but exactly 1 new `net._http_response` row.
HTTP 401 = secret mismatch; 500 = database write failure.

## 4. Optional one-time manual test (own approval; real POST, writes real review rows)

Run from a trusted shell with the secret in an env var; report only the HTTP
status and the `configured` / `outcome` fields, then confirm
`last_successful_sync_at` moved forward (step 3).

## 5. Rollback (touches only the new job and the 2 new secrets)

```sql
select cron.unschedule('google-reviews-daily-sync');
delete from vault.secrets where name in ('google_reviews_sync_url','google_reviews_sync_secret');
```

Already-synced reviews are not touched. Re-run step 0 to confirm the three
existing jobs are unchanged.

## What to expect

- A failed Google fetch does not delete anything: reconciliation deletions are
  skipped, `last_sync_error` is recorded, and the 30-day retention expiry
  still runs.
- If syncing fails for a long time, the public views hide the review cards
  and rating 30 days after the last good sync and the homepage shows the
  "Read our reviews on Google" fallback link.
- There are no automatic alerts. Look at `last_successful_sync_at` (for
  example weekly) and `last_sync_error`.

## One-time Preview cleanup (historical) — DO NOT RUN without separate owner approval

An unused "sync health" migration (`20261204200000`) was applied to the
**Preview** database only and then removed from the repo. Production never
had it. Its leftovers are empty and unreferenced by the app. Remove them from
Preview ONLY (never production), then delete this section.

```sql
begin;

do $$
begin
  if exists (select 1 from cron.job where jobname like 'google-reviews-health%' or jobname like 'google-reviews-hourly%') then
    raise exception 'old health cron job exists - unschedule it first';
  end if;
  if (select count(*) from public.google_reviews_alert_log)
   + (select count(*) from public.google_reviews_job_heartbeat)
   + (select count(*) from public.google_reviews_job_requests) > 0 then
    raise exception 'health tables are not empty - stop and ask the owner';
  end if;
end $$;

drop function if exists public.run_google_reviews_hourly(timestamptz);
drop function if exists public.check_google_reviews_health(timestamptz);
drop function if exists public.run_google_reviews_sync(timestamptz);
drop function if exists public.process_google_reviews_alerts(timestamptz);
drop function if exists public.google_reviews_chicago_hour(timestamptz);

drop table if exists public.google_reviews_job_requests;
drop table if exists public.google_reviews_job_heartbeat;
drop table if exists public.google_reviews_alert_log;

delete from supabase_migrations.schema_migrations where version = '20261204200000';

commit;
```

Parity checks afterwards (run on Preview and production; results must match):

```sql
select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname in ('google_reviews_alert_log','google_reviews_job_heartbeat','google_reviews_job_requests')) as tables_left,
       (select count(*) from pg_proc  where pronamespace = 'public'::regnamespace and proname in ('google_reviews_chicago_hour','run_google_reviews_sync','process_google_reviews_alerts','check_google_reviews_health','run_google_reviews_hourly')) as functions_left,
       (select count(*) from supabase_migrations.schema_migrations where version = '20261204200000') as history_row_left;   -- all 0 on both

select count(*) as versions, md5(string_agg(version, ',' order by version)) as versions_md5
from supabase_migrations.schema_migrations;   -- equal on both, and equal to the number of files in supabase/migrations
```
