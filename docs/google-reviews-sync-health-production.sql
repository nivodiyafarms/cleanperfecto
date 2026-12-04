-- ============================================================================
-- PRODUCTION ACTIVATION REFERENCE: Google reviews sync health & hourly expiry
--
-- WARNING:
--   - NOT a migration and NOT auto-run.
--   - Requires explicit owner approval before running.
--   - Confirm target Supabase project ref is PRODUCTION: numabqpfnigejtdwpxng.
--   - NEVER run this on Preview (pitvmtsenkcuapixrilg) by mistake.
--   - NEVER select the `command` column from cron.job (it may contain secrets
--     in legacy jobs). Select only jobid, jobname, schedule, active.
--   - Do NOT modify or unschedule the three existing production jobs:
--       1. cleanperfecto-notification-dispatch
--       2. retry_stuck_webhook_events
--       3. cleanup-rate-limit-buckets
-- ============================================================================

-- ---- 0. Production apply (migration only, before scheduling) ---------------
-- Migration file (single additive file):
--   supabase/migrations/20261204200000_google_reviews_sync_health.sql
--
-- CLI sequence (only under explicit owner sign-off):
--   1. Read-only preflight:
--        supabase migration list --linked
--        (plus the cron.job query in section 1 below — confirm 3 existing jobs only)
--   2. Dry-run:
--        supabase db push --linked --dry-run
--   3. Apply that one file only:
--        supabase db push --linked
--   4. Run the read-only migration postcheck queries below before scheduling.

-- Migration postcheck: 3 new tables exist with RLS enabled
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

-- Migration postcheck: 5 new functions exist; EXECUTE not granted to anon/authenticated/service_role/public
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

-- ---- 1. Preflight (read-only) ----------------------------------------------
-- Confirm the three existing jobs are present and active, and that none of the
-- three new Google reviews jobs exist yet.

select jobid, jobname, schedule, active
from cron.job
order by jobname;

-- ---- 2. Schedule jobs (COMMENTED OUT by default) ---------------------------
-- Why UTC 15 and 16 both fire for sync and health:
--   America/Chicago is UTC-5 (CDT) in summer and UTC-6 (CST) in winter.
--   10:00 America/Chicago is 15:00 UTC in CDT and 16:00 UTC in CST.
--   Both 15 and 16 fire, and the Chicago-hour guard (= 10) inside each
--   function makes exactly one of them act, so DST transitions need no edits.
--   The hourly job has no hour guard (pg_net responses live only 6 hours).
--
-- Note: if delivery is enabled later, only pending alerts newer than 48h are
-- mailed; heartbeat_stale alerts are delivered only by the Vercel route.
-- Do NOT register a Vercel Cron for /api/cron/google-reviews-heartbeat-check
-- now (Vercel Cron only sends Authorization: Bearer with CRON_SECRET).
--
-- Uncomment ONLY after owner approval, migration apply, and Vault secret setup:

-- select cron.schedule(
--   'google-reviews-sync',
--   '0 15,16 * * *',
--   $$select public.run_google_reviews_sync();$$
-- );

-- select cron.schedule(
--   'google-reviews-health',
--   '30 15,16 * * *',
--   $$select public.check_google_reviews_health();$$
-- );

-- select cron.schedule(
--   'google-reviews-expiry',
--   '5 * * * *',
--   $$select public.run_google_reviews_hourly();$$
-- );

-- ---- 3. Postcheck (read-only) ----------------------------------------------
-- Confirm all 6 jobs (3 existing + 3 new) have expected names, schedules, and
-- active = true. Never select `command`.

select jobid, jobname, schedule, active
from cron.job
order by jobname;

select job_name, last_run_at, last_success_at, last_status, last_detail, updated_at
from public.google_reviews_job_heartbeat
order by job_name;

select alert_key, alert_type, delivery_state, attempts, last_error, sent_at, created_at
from public.google_reviews_alert_log
order by created_at desc
limit 20;

-- ---- 4. Exact production rollback ------------------------------------------
-- Ordered rollback:
--   1. Unschedule the three new jobs (below)
--   2. Optional: drop the 5 new functions and 3 new tables (full removal below)
--   3. Roll back Vercel production deployment
--   4. Delete Vault secrets by name if created:
--        google_reviews_sync_url, google_reviews_sync_secret,
--        google_reviews_alert_resend_api_key, google_reviews_alert_recipient,
--        google_reviews_alert_from
--   5. Remove Vercel env vars if created:
--        GOOGLE_REVIEWS_ALERT_EMAIL, CRON_GOOGLE_REVIEWS_HEARTBEAT_SECRET
--
-- Safe: never names or touches cleanperfecto-notification-dispatch,
-- retry_stuck_webhook_events, or cleanup-rate-limit-buckets.

-- Step 1: Unschedule ONLY the three new jobs
-- select cron.unschedule(jobid)
-- from cron.job
-- where jobname in (
--   'google-reviews-sync',
--   'google-reviews-health',
--   'google-reviews-expiry'
-- );

-- Step 2 (optional): Full removal — drop the 5 new functions and 3 new tables
-- ONLY after unscheduling above. Never touches any existing objects.
-- drop function if exists public.run_google_reviews_hourly(timestamptz);
-- drop function if exists public.check_google_reviews_health(timestamptz);
-- drop function if exists public.process_google_reviews_alerts(timestamptz);
-- drop function if exists public.run_google_reviews_sync(timestamptz);
-- drop function if exists public.google_reviews_chicago_hour(timestamptz);
-- drop table if exists public.google_reviews_job_requests;
-- drop table if exists public.google_reviews_job_heartbeat;
-- drop table if exists public.google_reviews_alert_log;
