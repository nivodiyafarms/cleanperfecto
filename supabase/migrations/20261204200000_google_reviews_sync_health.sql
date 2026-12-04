-- ============================================================================
-- Migration: Google reviews sync health monitoring, alert log, and hourly job.
--
-- Additive only. Does not edit existing tables, views, or functions (including
-- public.expire_stale_google_reviews() and the 30-day retention rule).
-- Schedules NO pg_cron jobs and writes NO Vault secrets. Functions only READ
-- Vault secrets by name at runtime and no-op safely when secrets are absent.
-- ============================================================================

-- ---- Tables ----------------------------------------------------------------

create table if not exists public.google_reviews_alert_log (
  id uuid primary key default gen_random_uuid(),
  alert_key text not null unique,
  alert_type text not null check (
    alert_type in (
      'sync_missed',
      'deadline_7d',
      'deadline_3d',
      'deadline_1d',
      'hidden',
      'heartbeat_stale'
    )
  ),
  subject text not null,
  body text not null,
  delivery_state text not null default 'pending' check (
    delivery_state in ('pending', 'sent', 'failed')
  ),
  attempts integer not null default 0,
  last_error text,
  provider_message_id text,
  request_id bigint,
  next_attempt_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists google_reviews_alert_log_delivery_idx
  on public.google_reviews_alert_log (delivery_state, next_attempt_at)
  where delivery_state <> 'sent';

alter table public.google_reviews_alert_log enable row level security;
revoke all on table public.google_reviews_alert_log from public, anon, authenticated;
grant select, insert, update on table public.google_reviews_alert_log to service_role;

create table if not exists public.google_reviews_job_heartbeat (
  job_name text primary key check (
    job_name in ('sync', 'health', 'expiry', 'alert_delivery')
  ),
  last_run_at timestamptz,
  last_success_at timestamptz,
  last_status text,
  last_detail text,
  updated_at timestamptz not null default now()
);

alter table public.google_reviews_job_heartbeat enable row level security;
revoke all on table public.google_reviews_job_heartbeat from public, anon, authenticated;
grant select, insert, update on table public.google_reviews_job_heartbeat to service_role;

create table if not exists public.google_reviews_job_requests (
  id uuid primary key default gen_random_uuid(),
  job_name text not null,
  run_local_date date not null,
  request_id bigint,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  http_status integer,
  outcome text not null default 'pending',
  unique (job_name, run_local_date)
);

alter table public.google_reviews_job_requests enable row level security;
revoke all on table public.google_reviews_job_requests from public, anon, authenticated;
grant select, insert, update on table public.google_reviews_job_requests to service_role;

-- ---- Functions -------------------------------------------------------------

-- Helper: returns the hour (0-23) in America/Chicago for DST-safe scheduling.
create or replace function public.google_reviews_chicago_hour(
  p_now timestamptz default now()
)
returns integer
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  return extract(hour from (p_now at time zone 'America/Chicago'))::integer;
end;
$$;

revoke all on function public.google_reviews_chicago_hour(timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.google_reviews_chicago_hour(timestamptz) to postgres;

-- Daily sync trigger: runs only at 10:xx America/Chicago, at most once per local date.
create or replace function public.run_google_reviews_sync(
  p_now timestamptz default now()
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_sync_url text;
  v_sync_secret text;
  v_local_date date;
  v_row_id uuid;
  v_request_id bigint;
begin
  if public.google_reviews_chicago_hour(p_now) <> 10 then
    return 'skipped_hour_guard';
  end if;

  select nullif(btrim(decrypted_secret), '')
  into v_sync_url
  from vault.decrypted_secrets
  where name = 'google_reviews_sync_url'
  limit 1;

  select nullif(btrim(decrypted_secret), '')
  into v_sync_secret
  from vault.decrypted_secrets
  where name = 'google_reviews_sync_secret'
  limit 1;

  if v_sync_url is null or v_sync_secret is null then
    return 'skipped_missing_secret';
  end if;

  v_local_date := (p_now at time zone 'America/Chicago')::date;

  insert into public.google_reviews_job_requests (
    job_name,
    run_local_date,
    created_at,
    outcome
  )
  values (
    'sync',
    v_local_date,
    p_now,
    'pending'
  )
  on conflict (job_name, run_local_date) do nothing
  returning id into v_row_id;

  if v_row_id is null then
    return 'skipped_duplicate';
  end if;

  v_request_id := net.http_post(
    url := v_sync_url,
    body := '{}'::jsonb,
    params := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', v_sync_secret
    ),
    timeout_milliseconds := 60000
  );

  update public.google_reviews_job_requests
  set request_id = v_request_id
  where id = v_row_id;

  insert into public.google_reviews_job_heartbeat (
    job_name,
    last_run_at,
    last_status,
    last_detail,
    updated_at
  )
  values (
    'sync',
    p_now,
    'posted',
    'request_id=' || coalesce(v_request_id::text, 'null'),
    p_now
  )
  on conflict (job_name) do update set
    last_run_at = excluded.last_run_at,
    last_status = excluded.last_status,
    last_detail = excluded.last_detail,
    updated_at = excluded.updated_at;

  return 'posted';
end;
$$;

revoke all on function public.run_google_reviews_sync(timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.run_google_reviews_sync(timestamptz) to postgres;

-- Alert delivery processor: resolves in-flight pg_net Resend responses and sends
-- pending/retryable alert rows using stable Idempotency-Key = alert_key.
create or replace function public.process_google_reviews_alerts(
  p_now timestamptz default now()
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_api_key text;
  v_recipient text;
  v_from text;
  v_rec record;
  v_resp record;
  v_msg_id text;
  v_err text;
  v_req_id bigint;
  v_next_attempts integer;
  v_backoff interval;
  v_resolved integer := 0;
  v_sent integer := 0;
begin
  select nullif(btrim(decrypted_secret), '')
  into v_api_key
  from vault.decrypted_secrets
  where name = 'google_reviews_alert_resend_api_key'
  limit 1;

  select nullif(btrim(decrypted_secret), '')
  into v_recipient
  from vault.decrypted_secrets
  where name = 'google_reviews_alert_recipient'
  limit 1;

  select nullif(btrim(decrypted_secret), '')
  into v_from
  from vault.decrypted_secrets
  where name = 'google_reviews_alert_from'
  limit 1;

  if v_api_key is null or v_recipient is null or v_from is null then
    return 'delivery_disabled';
  end if;

  -- (a) Resolve in-flight Resend requests from net._http_response.
  for v_rec in
    select id, request_id, last_attempt_at, created_at
    from public.google_reviews_alert_log
    where request_id is not null
      and delivery_state <> 'sent'
    order by created_at asc
    limit 20
  loop
    select status_code, content, timed_out, error_msg
    into v_resp
    from net._http_response
    where id = v_rec.request_id
    limit 1;

    if found then
      if not coalesce(v_resp.timed_out, false)
         and v_resp.error_msg is null
         and v_resp.status_code between 200 and 299 then
        v_msg_id := null;
        begin
          v_msg_id := nullif(btrim((v_resp.content::jsonb)->>'id'), '');
        exception when others then
          v_msg_id := null;
        end;

        update public.google_reviews_alert_log
        set delivery_state = 'sent',
            sent_at = p_now,
            provider_message_id = v_msg_id,
            last_error = null,
            request_id = null,
            updated_at = p_now
        where id = v_rec.id;
      else
        v_err := left(
          case
            when coalesce(v_resp.timed_out, false) then 'timed_out'
            when v_resp.error_msg is not null then 'net_error: ' || v_resp.error_msg
            else 'http_' || coalesce(v_resp.status_code::text, 'unknown') || ': ' || coalesce(v_resp.content, '')
          end,
          300
        );

        update public.google_reviews_alert_log
        set delivery_state = 'failed',
            last_error = v_err,
            request_id = null,
            updated_at = p_now
        where id = v_rec.id;
      end if;
      v_resolved := v_resolved + 1;
    elsif coalesce(v_rec.last_attempt_at, v_rec.created_at) <= p_now - interval '10 minutes' then
      update public.google_reviews_alert_log
      set delivery_state = 'failed',
          last_error = 'no_response',
          request_id = null,
          updated_at = p_now
      where id = v_rec.id;
      v_resolved := v_resolved + 1;
    end if;
  end loop;

  -- Expire stale never-delivered ('pending') rows older than 48 hours without
  -- touching attempts. Rows already 'failed' keep their real last_error.
  -- Exclude 'heartbeat_stale' rows: those are owned by the Vercel heartbeat route
  -- (when DB watchdogs are broken, Postgres must not expire or send them).
  update public.google_reviews_alert_log
  set delivery_state = 'failed',
      last_error = 'expired_undelivered',
      updated_at = p_now
  where delivery_state = 'pending'
    and alert_type <> 'heartbeat_stale'
    and request_id is null
    and created_at <= p_now - interval '48 hours'
    and coalesce(last_error, '') <> 'expired_undelivered';

  -- (b) Send pending or retryable failed rows (up to 10 per run).
  -- Exclude 'heartbeat_stale' rows: owned by the Vercel heartbeat route.
  for v_rec in
    select id, alert_key, subject, body, attempts
    from public.google_reviews_alert_log
    where delivery_state in ('pending', 'failed')
      and alert_type <> 'heartbeat_stale'
      and request_id is null
      and attempts < 6
      and next_attempt_at <= p_now
      and created_at > p_now - interval '48 hours'
    order by created_at asc
    limit 10
  loop
    v_next_attempts := v_rec.attempts + 1;
    v_backoff := case v_next_attempts
      when 1 then interval '1 hour'
      when 2 then interval '3 hours'
      when 3 then interval '6 hours'
      when 4 then interval '12 hours'
      else interval '24 hours'
    end;

    v_req_id := net.http_post(
      url := 'https://api.resend.com/emails',
      body := jsonb_build_object(
        'from', v_from,
        'to', jsonb_build_array(v_recipient),
        'subject', v_rec.subject,
        'text', v_rec.body
      ),
      params := '{}'::jsonb,
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || v_api_key,
        'Content-Type', 'application/json',
        'Idempotency-Key', v_rec.alert_key
      ),
      timeout_milliseconds := 15000
    );

    update public.google_reviews_alert_log
    set request_id = v_req_id,
        attempts = v_next_attempts,
        last_attempt_at = p_now,
        next_attempt_at = p_now + v_backoff,
        updated_at = p_now
    where id = v_rec.id;

    v_sent := v_sent + 1;
  end loop;

  return 'processed:resolved=' || v_resolved::text || ',sent=' || v_sent::text;
end;
$$;

revoke all on function public.process_google_reviews_alerts(timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.process_google_reviews_alerts(timestamptz) to postgres;

-- Daily health check: runs only at 10:xx America/Chicago (scheduled at 10:30).
create or replace function public.check_google_reviews_health(
  p_now timestamptz default now()
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_local_date date;
  v_today_window_start timestamptz;
  v_req record;
  v_resp record;
  v_today_req_status integer;
  v_today_req_outcome text;
  v_sync_state record;
  v_last_success_str text;
  v_body text;
  v_deadline timestamptz;
  v_deadline_date date;
  v_deadline_str text;
  v_tier text;
  v_delivery_note text;
begin
  if public.google_reviews_chicago_hour(p_now) <> 10 then
    return 'skipped_hour_guard';
  end if;

  v_local_date := (p_now at time zone 'America/Chicago')::date;
  v_today_window_start := (v_local_date::timestamp + time '10:00') at time zone 'America/Chicago';

  -- (i) Resolve today/yesterday sync pg_net request rows for diagnostics only.
  for v_req in
    select id, request_id, created_at
    from public.google_reviews_job_requests
    where job_name = 'sync'
      and run_local_date in (v_local_date, v_local_date - 1)
      and resolved_at is null
      and request_id is not null
  loop
    select status_code, timed_out, error_msg
    into v_resp
    from net._http_response
    where id = v_req.request_id
    limit 1;

    if found then
      update public.google_reviews_job_requests
      set http_status = v_resp.status_code,
          resolved_at = p_now,
          outcome = case
            when coalesce(v_resp.timed_out, false) then 'timed_out'
            when v_resp.error_msg is not null then 'http_error'
            when v_resp.status_code between 200 and 299 then 'http_ok'
            else 'http_error'
          end
      where id = v_req.id;
    elsif v_req.created_at <= p_now - interval '10 minutes' then
      update public.google_reviews_job_requests
      set resolved_at = p_now,
          outcome = 'no_response'
      where id = v_req.id;
    end if;
  end loop;

  select http_status, outcome
  into v_today_req_status, v_today_req_outcome
  from public.google_reviews_job_requests
  where job_name = 'sync'
    and run_local_date = v_local_date
  limit 1;

  -- (ii) Read sync state singleton (id = 1).
  select last_successful_sync_at, last_sync_attempt_at, last_sync_error
  into v_sync_state
  from public.google_business_profile_sync_state
  where id = 1;

  v_last_success_str := case
    when v_sync_state.last_successful_sync_at is null then 'never'
    else to_char(v_sync_state.last_successful_sync_at at time zone 'America/Chicago', 'YYYY-MM-DD HH24:MI') || ' America/Chicago'
  end;

  -- (iii) SYNC MISSED check.
  if v_sync_state.last_successful_sync_at is null
     or v_sync_state.last_successful_sync_at < v_today_window_start then
    if v_sync_state.last_sync_attempt_at is null
       or v_sync_state.last_sync_attempt_at < v_today_window_start then
      v_body :=
        'Daily Google reviews sync did not run in today''s 10:00 America/Chicago window.' || E'\n' ||
        'No sync attempt was recorded by the app (possible website, route, or HTTP problem).' || E'\n' ||
        'Sync request status: ' || coalesce(v_today_req_outcome, 'no_request_logged') ||
        case when v_today_req_status is not null then ' (HTTP ' || v_today_req_status::text || ')' else '' end || E'\n' ||
        'Last successful sync: ' || v_last_success_str || '.';
    else
      v_body :=
        'Daily Google reviews sync ran in today''s 10:00 America/Chicago window but failed.' || E'\n' ||
        'Last sync error: ' || left(coalesce(nullif(btrim(v_sync_state.last_sync_error), ''), 'unknown'), 150) || E'\n' ||
        'Last successful sync: ' || v_last_success_str || '.';
    end if;

    insert into public.google_reviews_alert_log (
      alert_key,
      alert_type,
      subject,
      body,
      next_attempt_at,
      created_at,
      updated_at
    )
    values (
      'sync_missed:' || to_char(v_local_date, 'YYYY-MM-DD'),
      'sync_missed',
      'CleanPerfecto: Google reviews sync missed (' || to_char(v_local_date, 'YYYY-MM-DD') || ')',
      v_body,
      p_now,
      p_now,
      p_now
    )
    on conflict (alert_key) do nothing;
  end if;

  -- (iv) 30-day visibility deadline check (most severe tier only).
  if v_sync_state.last_successful_sync_at is not null then
    v_deadline := v_sync_state.last_successful_sync_at + interval '30 days';
    v_deadline_date := (v_deadline at time zone 'America/Chicago')::date;
    v_deadline_str := to_char(v_deadline at time zone 'America/Chicago', 'YYYY-MM-DD HH24:MI') || ' America/Chicago';

    v_tier := case
      when p_now >= v_deadline then 'hidden'
      when v_deadline - p_now <= interval '1 day' then 'deadline_1d'
      when v_deadline - p_now <= interval '3 days' then 'deadline_3d'
      when v_deadline - p_now <= interval '7 days' then 'deadline_7d'
      else null
    end;

    if v_tier is not null then
      v_body :=
        'Google reviews 30-day retention status: ' || v_tier || '.' || E'\n' ||
        'Last successful sync: ' || v_last_success_str || '.' || E'\n' ||
        'Deadline: ' || v_deadline_str || '.' || E'\n' ||
        'At that deadline, homepage review cards and overall rating hide automatically, ' ||
        'and the homepage falls back to a plain "Read our reviews on Google" link.';

      insert into public.google_reviews_alert_log (
        alert_key,
        alert_type,
        subject,
        body,
        next_attempt_at,
        created_at,
        updated_at
      )
      values (
        v_tier || ':' || to_char(v_deadline_date, 'YYYY-MM-DD'),
        v_tier,
        'CleanPerfecto: Google reviews ' || v_tier || ' (' || to_char(v_deadline_date, 'YYYY-MM-DD') || ')',
        v_body,
        p_now,
        p_now,
        p_now
      )
      on conflict (alert_key) do nothing;
    end if;
  end if;

  -- (v) Attempt alert delivery; delivery errors must not prevent recording the health heartbeat.
  begin
    perform public.process_google_reviews_alerts(p_now);
  exception when others then
    v_delivery_note := left('alert_delivery_error: ' || sqlerrm, 250);
  end;

  -- (vi) Update health heartbeat last, only after all health checks succeeded.
  insert into public.google_reviews_job_heartbeat (
    job_name,
    last_run_at,
    last_success_at,
    last_status,
    last_detail,
    updated_at
  )
  values (
    'health',
    p_now,
    p_now,
    'ok',
    coalesce(v_delivery_note, 'ok'),
    p_now
  )
  on conflict (job_name) do update set
    last_run_at = excluded.last_run_at,
    last_success_at = excluded.last_success_at,
    last_status = excluded.last_status,
    last_detail = excluded.last_detail,
    updated_at = excluded.updated_at;

  return 'ok';
end;
$$;

revoke all on function public.check_google_reviews_health(timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.check_google_reviews_health(timestamptz) to postgres;

-- Hourly job (no hour guard):
-- (a) Runs DB-only expiry via existing public.expire_stale_google_reviews() unchanged.
-- (b) Runs alert delivery in an isolated block so delivery issues never block/undo expiry.
-- Delivery shares the hourly job because pg_net response rows live only 6 hours and
-- must be read at least hourly.
create or replace function public.run_google_reviews_hourly(
  p_now timestamptz default now()
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_stale_before integer;
  v_delivery_status text;
  v_delivery_err text;
begin
  -- (a) Expiry: count stale rows for diagnostic detail, then call existing function unchanged.
  select count(*)::integer
  into v_stale_before
  from public.google_business_profile_reviews
  where last_seen_at < p_now - interval '30 days';

  perform public.expire_stale_google_reviews();

  insert into public.google_reviews_job_heartbeat (
    job_name,
    last_run_at,
    last_success_at,
    last_status,
    last_detail,
    updated_at
  )
  values (
    'expiry',
    p_now,
    p_now,
    'ok',
    'stale_before_call=' || v_stale_before::text,
    p_now
  )
  on conflict (job_name) do update set
    last_run_at = excluded.last_run_at,
    last_success_at = excluded.last_success_at,
    last_status = excluded.last_status,
    last_detail = excluded.last_detail,
    updated_at = excluded.updated_at;

  -- (b) Alert delivery: isolated so a delivery error never blocks or rolls back expiry.
  begin
    v_delivery_status := public.process_google_reviews_alerts(p_now);

    insert into public.google_reviews_job_heartbeat (
      job_name,
      last_run_at,
      last_success_at,
      last_status,
      last_detail,
      updated_at
    )
    values (
      'alert_delivery',
      p_now,
      p_now,
      left(coalesce(v_delivery_status, 'ok'), 100),
      'ok',
      p_now
    )
    on conflict (job_name) do update set
      last_run_at = excluded.last_run_at,
      last_success_at = excluded.last_success_at,
      last_status = excluded.last_status,
      last_detail = excluded.last_detail,
      updated_at = excluded.updated_at;
  exception when others then
    v_delivery_err := left(sqlerrm, 250);
    insert into public.google_reviews_job_heartbeat (
      job_name,
      last_run_at,
      last_status,
      last_detail,
      updated_at
    )
    values (
      'alert_delivery',
      p_now,
      'error',
      v_delivery_err,
      p_now
    )
    on conflict (job_name) do update set
      last_run_at = excluded.last_run_at,
      last_status = excluded.last_status,
      last_detail = excluded.last_detail,
      updated_at = excluded.updated_at;
    v_delivery_status := 'delivery_error';
  end;

  return 'ok:' || coalesce(v_delivery_status, 'ok');
end;
$$;

revoke all on function public.run_google_reviews_hourly(timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.run_google_reviews_hourly(timestamptz) to postgres;
