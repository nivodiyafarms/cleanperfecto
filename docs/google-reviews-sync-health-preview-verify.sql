-- ============================================================================
-- PREVIEW VERIFICATION HARNESS (ROLLBACK-ONLY)
--
-- Target: Preview Supabase project ONLY (pitvmtsenkcuapixrilg).
-- NEVER run on production (numabqpfnigejtdwpxng).
--
-- LOUD SAFETY NOTICE — REAL PREVIEW ROWS & ROLLBACK:
--   Section 8 runs `run_google_reviews_hourly()`, which calls the real
--   `expire_stale_google_reviews()`. Preview holds 18 real cached review rows
--   last seen 2026-10-31 (>30 days old), so those stale rows ARE deleted
--   *ONLY INSIDE THIS ROLLED-BACK DO BLOCK* and are immediately restored when
--   the DO block raises `ROLLBACK_OK: ...` at the end.
--   After running this harness, the coordinator MUST re-check the 18 real
--   review rows and 5 pinned reviews to confirm zero persistent changes.
--
-- Safety properties:
--   1. Runs inside a single DO block that ALWAYS finishes by raising
--      'ROLLBACK_OK: ...' so PostgreSQL rolls back EVERY change (synthetic
--      reviews, synthetic Vault secrets, alert rows, heartbeats, pg_net rows,
--      and any temporary expiry deletions).
--   2. Uses obviously fake URLs/keys (https://example.invalid, fake-key).
--      Because the transaction rolls back, pg_net background workers never
--      see the uncommitted queue rows and no real HTTP request is ever sent.
--   3. Synthetic review rows use google_review_id starting with 'synthetic-'.
-- ============================================================================

do $$
declare
  v_res text;
  v_count integer;
  v_real_before integer;
  v_real_stale_before integer;
  v_real_after integer;
  v_alert record;
  v_req record;
  v_hb record;
  v_t0 timestamptz := '2026-12-01T16:30:00Z'::timestamptz;
  v_raised boolean := false;
begin
  -- Snapshot real review counts before any expiry call.
  select count(*)::integer
  into v_real_before
  from public.google_business_profile_reviews
  where google_review_id not like 'synthetic-%';

  select count(*)::integer
  into v_real_stale_before
  from public.google_business_profile_reviews
  where google_review_id not like 'synthetic-%'
    and last_seen_at < now() - interval '30 days';

  -- Clean any pre-existing health tables inside this rolled-back transaction.
  delete from public.google_reviews_alert_log;
  delete from public.google_reviews_job_heartbeat;
  delete from public.google_reviews_job_requests;

  -- 1. DST hour-guard checks (America/Chicago = 10)
  -- 2026-03-08: spring forward to CDT (UTC-5) -> 15:00Z is 10:00 CDT, 16:00Z is 11:00 CDT
  if public.google_reviews_chicago_hour('2026-03-08T15:00:00Z'::timestamptz) <> 10 then
    raise exception 'FAIL: 2026-03-08 15:00Z should be Chicago hour 10';
  end if;
  if public.google_reviews_chicago_hour('2026-03-08T16:00:00Z'::timestamptz) = 10 then
    raise exception 'FAIL: 2026-03-08 16:00Z should NOT be Chicago hour 10';
  end if;

  -- 2026-11-01: fall back to CST (UTC-6) -> 16:00Z is 10:00 CST, 15:00Z is 09:00 CST
  if public.google_reviews_chicago_hour('2026-11-01T15:00:00Z'::timestamptz) = 10 then
    raise exception 'FAIL: 2026-11-01 15:00Z should NOT be Chicago hour 10';
  end if;
  if public.google_reviews_chicago_hour('2026-11-01T16:00:00Z'::timestamptz) <> 10 then
    raise exception 'FAIL: 2026-11-01 16:00Z should be Chicago hour 10';
  end if;

  -- 2027-03-14: spring forward to CDT (UTC-5) -> 15:00Z is 10:00 CDT, 16:00Z is 11:00 CDT
  if public.google_reviews_chicago_hour('2027-03-14T15:00:00Z'::timestamptz) <> 10 then
    raise exception 'FAIL: 2027-03-14 15:00Z should be Chicago hour 10';
  end if;
  if public.google_reviews_chicago_hour('2027-03-14T16:00:00Z'::timestamptz) = 10 then
    raise exception 'FAIL: 2027-03-14 16:00Z should NOT be Chicago hour 10';
  end if;

  -- 2. Missing secrets -> no-op
  delete from vault.secrets
  where name in (
    'google_reviews_sync_url',
    'google_reviews_sync_secret',
    'google_reviews_alert_resend_api_key',
    'google_reviews_alert_recipient',
    'google_reviews_alert_from'
  );

  v_res := public.run_google_reviews_sync('2026-12-04T16:00:00Z'::timestamptz);
  if v_res <> 'skipped_missing_secret' then
    raise exception 'FAIL: expected skipped_missing_secret, got %', v_res;
  end if;

  v_res := public.process_google_reviews_alerts('2026-12-04T16:00:00Z'::timestamptz);
  if v_res <> 'delivery_disabled' then
    raise exception 'FAIL: expected delivery_disabled, got %', v_res;
  end if;

  -- 3. Sync duplicate guard on same Chicago date (with synthetic Vault secrets)
  perform vault.create_secret('https://example.invalid/api/cron/sync-google-reviews', 'google_reviews_sync_url', 'synthetic test');
  perform vault.create_secret('synthetic-sync-secret', 'google_reviews_sync_secret', 'synthetic test');

  v_res := public.run_google_reviews_sync('2026-12-04T15:00:00Z'::timestamptz);
  if v_res <> 'skipped_hour_guard' then
    raise exception 'FAIL: expected skipped_hour_guard at 15:00Z in winter, got %', v_res;
  end if;

  v_res := public.run_google_reviews_sync('2026-12-04T16:00:00Z'::timestamptz);
  if v_res <> 'posted' then
    raise exception 'FAIL: expected posted, got %', v_res;
  end if;

  v_res := public.run_google_reviews_sync('2026-12-04T16:05:00Z'::timestamptz);
  if v_res <> 'skipped_duplicate' then
    raise exception 'FAIL: expected skipped_duplicate, got %', v_res;
  end if;

  -- 4. Missed sync alert + dedupe on second run
  update public.google_business_profile_sync_state
  set last_successful_sync_at = '2026-12-03T16:00:00Z'::timestamptz,
      last_sync_attempt_at = '2026-12-04T16:01:00Z'::timestamptz,
      last_sync_error = 'google_api_503'
  where id = 1;

  v_res := public.check_google_reviews_health('2026-12-04T16:30:00Z'::timestamptz);
  if v_res <> 'ok' then
    raise exception 'FAIL: expected ok from health check, got %', v_res;
  end if;

  v_res := public.check_google_reviews_health('2026-12-04T16:35:00Z'::timestamptz);
  if v_res <> 'ok' then
    raise exception 'FAIL: expected ok on second health check, got %', v_res;
  end if;

  select count(*)::integer
  into v_count
  from public.google_reviews_alert_log
  where alert_key = 'sync_missed:2026-12-04';
  if v_count <> 1 then
    raise exception 'FAIL: expected exactly 1 sync_missed alert, got %', v_count;
  end if;

  -- 5. Deadline tiers: 7d, 3d, 1d, hidden (most severe only, once per deadline, re-arms on new success)
  -- Base success: 2026-11-10T16:00:00Z -> deadline 2026-12-10T16:00:00Z (Chicago date 2026-12-10)
  update public.google_business_profile_sync_state
  set last_successful_sync_at = '2026-11-10T16:00:00Z'::timestamptz,
      last_sync_attempt_at = '2026-11-10T16:00:00Z'::timestamptz,
      last_sync_error = null
  where id = 1;

  -- 5 days left -> deadline_7d
  perform public.check_google_reviews_health('2026-12-05T16:30:00Z'::timestamptz);
  select count(*)::integer into v_count from public.google_reviews_alert_log where alert_key = 'deadline_7d:2026-12-10';
  if v_count <> 1 then raise exception 'FAIL: expected deadline_7d:2026-12-10'; end if;

  -- 2 days left -> deadline_3d
  perform public.check_google_reviews_health('2026-12-08T16:30:00Z'::timestamptz);
  select count(*)::integer into v_count from public.google_reviews_alert_log where alert_key = 'deadline_3d:2026-12-10';
  if v_count <> 1 then raise exception 'FAIL: expected deadline_3d:2026-12-10'; end if;

  -- <1 day left -> deadline_1d
  perform public.check_google_reviews_health('2026-12-09T16:30:00Z'::timestamptz);
  select count(*)::integer into v_count from public.google_reviews_alert_log where alert_key = 'deadline_1d:2026-12-10';
  if v_count <> 1 then raise exception 'FAIL: expected deadline_1d:2026-12-10'; end if;

  -- Past deadline -> hidden
  perform public.check_google_reviews_health('2026-12-10T16:30:00Z'::timestamptz);
  select count(*)::integer into v_count from public.google_reviews_alert_log where alert_key = 'hidden:2026-12-10';
  if v_count <> 1 then raise exception 'FAIL: expected hidden:2026-12-10'; end if;

  -- Re-arm after a new success (2026-12-11T16:00:00Z -> deadline 2027-01-10)
  update public.google_business_profile_sync_state
  set last_successful_sync_at = '2026-12-11T16:00:00Z'::timestamptz
  where id = 1;
  perform public.check_google_reviews_health('2027-01-05T16:30:00Z'::timestamptz);
  select count(*)::integer into v_count from public.google_reviews_alert_log where alert_key = 'deadline_7d:2027-01-10';
  if v_count <> 1 then raise exception 'FAIL: expected re-armed deadline_7d:2027-01-10'; end if;

  -- 6. Delivery failure + retry with same alert_key / Idempotency-Key semantics
  delete from public.google_reviews_alert_log;
  perform vault.create_secret('re_synthetic_fake_key', 'google_reviews_alert_resend_api_key', 'synthetic test');
  perform vault.create_secret('ops@example.invalid', 'google_reviews_alert_recipient', 'synthetic test');
  perform vault.create_secret('CleanPerfecto <alerts@example.invalid>', 'google_reviews_alert_from', 'synthetic test');

  insert into public.google_reviews_alert_log (alert_key, alert_type, subject, body, next_attempt_at, created_at, updated_at)
  values ('sync_missed:2026-12-04', 'sync_missed', 'Test', 'Test body', '2026-12-04T16:30:00Z'::timestamptz, '2026-12-04T16:30:00Z'::timestamptz, '2026-12-04T16:30:00Z'::timestamptz);

  -- First send attempt
  perform public.process_google_reviews_alerts('2026-12-04T16:30:00Z'::timestamptz);
  select * into v_alert from public.google_reviews_alert_log where alert_key = 'sync_missed:2026-12-04';
  if v_alert.request_id is null or v_alert.attempts <> 1 then
    raise exception 'FAIL: expected request_id set and attempts=1, got req=% attempts=%', v_alert.request_id, v_alert.attempts;
  end if;

  -- Simulate HTTP 500 from Resend
  insert into net._http_response (id, status_code, content, timed_out, error_msg, created)
  values (v_alert.request_id, 500, '{"message":"internal error"}', false, null, '2026-12-04T16:31:00Z'::timestamptz);

  -- Resolve failure (before backoff expires, so no retry yet)
  perform public.process_google_reviews_alerts('2026-12-04T17:00:00Z'::timestamptz);
  select * into v_alert from public.google_reviews_alert_log where alert_key = 'sync_missed:2026-12-04';
  if v_alert.delivery_state <> 'failed' or v_alert.request_id is not null then
    raise exception 'FAIL: expected failed state after 500, got state=% req=%', v_alert.delivery_state, v_alert.request_id;
  end if;

  -- Retry after 1h backoff expires
  perform public.process_google_reviews_alerts('2026-12-04T18:00:00Z'::timestamptz);
  select * into v_alert from public.google_reviews_alert_log where alert_key = 'sync_missed:2026-12-04';
  if v_alert.request_id is null or v_alert.attempts <> 2 then
    raise exception 'FAIL: expected retry request_id set and attempts=2, got req=% attempts=%', v_alert.request_id, v_alert.attempts;
  end if;

  -- Simulate HTTP 200 from Resend
  insert into net._http_response (id, status_code, content, timed_out, error_msg, created)
  values (v_alert.request_id, 200, '{"id":"msg_synthetic_123"}', false, null, '2026-12-04T18:01:00Z'::timestamptz);

  perform public.process_google_reviews_alerts('2026-12-04T19:00:00Z'::timestamptz);
  select * into v_alert from public.google_reviews_alert_log where alert_key = 'sync_missed:2026-12-04';
  if v_alert.delivery_state <> 'sent' or v_alert.provider_message_id <> 'msg_synthetic_123' or v_alert.sent_at is null then
    raise exception 'FAIL: expected sent with provider_message_id=msg_synthetic_123, got state=% id=%', v_alert.delivery_state, v_alert.provider_message_id;
  end if;

  -- 7. Heartbeat NOT updated when health function raises a real error (or skips hour)
  insert into public.google_reviews_job_heartbeat (job_name, last_run_at, last_success_at, last_status, last_detail, updated_at)
  values ('health', v_t0, v_t0, 'ok', 'seed', v_t0)
  on conflict (job_name) do update set
    last_run_at = excluded.last_run_at,
    last_success_at = excluded.last_success_at,
    last_status = excluded.last_status,
    last_detail = excluded.last_detail,
    updated_at = excluded.updated_at;

  v_raised := false;
  begin
    alter table public.google_business_profile_sync_state rename to google_business_profile_sync_state_x;
    perform public.check_google_reviews_health('2026-12-04T16:30:00Z'::timestamptz);
  exception when undefined_table then
    v_raised := true;
  end;

  if not v_raised then
    raise exception 'FAIL: check_google_reviews_health should have raised undefined_table';
  end if;

  if to_regclass('public.google_business_profile_sync_state') is null then
    raise exception 'FAIL: sub-block rollback should have restored google_business_profile_sync_state';
  end if;

  select * into v_hb from public.google_reviews_job_heartbeat where job_name = 'health';
  if v_hb.last_success_at <> v_t0 then
    raise exception 'FAIL: health heartbeat last_success_at changed after raised error (got %, expected %)', v_hb.last_success_at, v_t0;
  end if;

  -- Skipped-hour call also leaves heartbeat untouched
  v_res := public.check_google_reviews_health('2026-12-04T15:30:00Z'::timestamptz);
  if v_res <> 'skipped_hour_guard' then
    raise exception 'FAIL: expected skipped_hour_guard, got %', v_res;
  end if;
  select * into v_hb from public.google_reviews_job_heartbeat where job_name = 'health';
  if v_hb.last_success_at <> v_t0 then
    raise exception 'FAIL: health heartbeat last_success_at changed on hour-guard skip (got %, expected %)', v_hb.last_success_at, v_t0;
  end if;

  -- 8. Hourly expiry independent of website/secrets; deletes exact stale set (rolled back at end)
  delete from vault.secrets
  where name in (
    'google_reviews_sync_url',
    'google_reviews_sync_secret',
    'google_reviews_alert_resend_api_key',
    'google_reviews_alert_recipient',
    'google_reviews_alert_from'
  );

  insert into public.google_business_profile_reviews (
    google_review_id, reviewer_display_name, star_rating, review_text, review_created_at, review_updated_at, last_seen_at
  )
  values
    ('synthetic-old-1', 'Old Reviewer', 5, 'Old text', now() - interval '40 days', now() - interval '40 days', now() - interval '35 days'),
    ('synthetic-fresh-1', 'Fresh Reviewer', 5, 'Fresh text', now() - interval '2 days', now() - interval '2 days', now() - interval '1 day');

  v_res := public.run_google_reviews_hourly(now());
  if v_res not like 'ok:%' then
    raise exception 'FAIL: expected ok:* from run_google_reviews_hourly, got %', v_res;
  end if;

  select count(*)::integer into v_count from public.google_business_profile_reviews where google_review_id = 'synthetic-old-1';
  if v_count <> 0 then
    raise exception 'FAIL: synthetic-old-1 should have been expired';
  end if;

  select count(*)::integer into v_count from public.google_business_profile_reviews where google_review_id = 'synthetic-fresh-1';
  if v_count <> 1 then
    raise exception 'FAIL: synthetic-fresh-1 should NOT have been expired';
  end if;

  select count(*)::integer
  into v_real_after
  from public.google_business_profile_reviews
  where google_review_id not like 'synthetic-%';
  if v_real_after <> (v_real_before - v_real_stale_before) then
    raise exception 'FAIL: expected real_after=% (real_before=% - real_stale_before=%), got %',
      (v_real_before - v_real_stale_before), v_real_before, v_real_stale_before, v_real_after;
  end if;

  -- 9. Sync request resolution (http_ok 200 vs no_response after 10 minutes)
  delete from public.google_reviews_job_requests;

  insert into public.google_reviews_job_requests (job_name, run_local_date, request_id, created_at, outcome)
  values
    ('sync', '2026-12-04', 900001, '2026-12-04T16:00:00Z'::timestamptz, 'pending'),
    ('sync', '2026-12-03', 900002, '2026-12-03T16:00:00Z'::timestamptz, 'pending');

  insert into net._http_response (id, status_code, content, timed_out, error_msg, created)
  values (900001, 200, '{"ok":true}', false, null, '2026-12-04T16:00:05Z'::timestamptz);

  perform public.check_google_reviews_health('2026-12-04T16:30:00Z'::timestamptz);

  select * into v_req from public.google_reviews_job_requests where job_name = 'sync' and run_local_date = '2026-12-04';
  if v_req.outcome <> 'http_ok' or v_req.http_status <> 200 or v_req.resolved_at is null then
    raise exception 'FAIL: expected sync request 2026-12-04 to resolve http_ok/200, got outcome=% status=%', v_req.outcome, v_req.http_status;
  end if;

  select * into v_req from public.google_reviews_job_requests where job_name = 'sync' and run_local_date = '2026-12-03';
  if v_req.outcome <> 'no_response' or v_req.resolved_at is null then
    raise exception 'FAIL: expected sync request 2026-12-03 (>10m, no response) to resolve no_response, got outcome=%', v_req.outcome;
  end if;

  -- 10. heartbeat_stale exclusion: process_google_reviews_alerts must NOT send or expire heartbeat_stale
  delete from public.google_reviews_alert_log;
  perform vault.create_secret('re_synthetic_fake_key', 'google_reviews_alert_resend_api_key', 'synthetic test');
  perform vault.create_secret('ops@example.invalid', 'google_reviews_alert_recipient', 'synthetic test');
  perform vault.create_secret('CleanPerfecto <alerts@example.invalid>', 'google_reviews_alert_from', 'synthetic test');

  insert into public.google_reviews_alert_log (alert_key, alert_type, subject, body, next_attempt_at, created_at, updated_at)
  values
    ('heartbeat_stale:2026-12-04', 'heartbeat_stale', 'Stale', 'Stale body', '2026-12-04T16:30:00Z'::timestamptz, '2026-12-04T16:30:00Z'::timestamptz, '2026-12-04T16:30:00Z'::timestamptz),
    ('heartbeat_stale:2026-12-01', 'heartbeat_stale', 'Old stale', 'Old stale body', '2026-12-01T16:30:00Z'::timestamptz, '2026-12-01T16:30:00Z'::timestamptz, '2026-12-01T16:30:00Z'::timestamptz);

  perform public.process_google_reviews_alerts('2026-12-04T17:00:00Z'::timestamptz);

  select * into v_alert from public.google_reviews_alert_log where alert_key = 'heartbeat_stale:2026-12-04';
  if v_alert.attempts <> 0 or v_alert.request_id is not null or v_alert.delivery_state <> 'pending' then
    raise exception 'FAIL: heartbeat_stale recent row must not be attempted by DB processor, got state=% attempts=% req=%',
      v_alert.delivery_state, v_alert.attempts, v_alert.request_id;
  end if;

  select * into v_alert from public.google_reviews_alert_log where alert_key = 'heartbeat_stale:2026-12-01';
  if v_alert.attempts <> 0 or v_alert.request_id is not null or v_alert.delivery_state <> 'pending' or v_alert.last_error is not null then
    raise exception 'FAIL: heartbeat_stale old row must not be expired by DB processor, got state=% err=%',
      v_alert.delivery_state, v_alert.last_error;
  end if;

  -- 11. expired_undelivered: old pending becomes failed/expired_undelivered; old failed keeps its real last_error
  delete from public.google_reviews_alert_log;
  insert into public.google_reviews_alert_log (alert_key, alert_type, subject, body, delivery_state, attempts, last_error, next_attempt_at, created_at, updated_at)
  values
    ('sync_missed:2026-11-30', 'sync_missed', 'Old pending', 'Body', 'pending', 0, null, '2026-11-30T16:30:00Z'::timestamptz, '2026-11-30T16:30:00Z'::timestamptz, '2026-11-30T16:30:00Z'::timestamptz),
    ('sync_missed:2026-11-29', 'sync_missed', 'Old failed', 'Body', 'failed', 3, 'http_502: bad gateway', '2026-11-29T16:30:00Z'::timestamptz, '2026-11-29T16:30:00Z'::timestamptz, '2026-11-29T16:30:00Z'::timestamptz);

  perform public.process_google_reviews_alerts('2026-12-04T17:00:00Z'::timestamptz);

  select * into v_alert from public.google_reviews_alert_log where alert_key = 'sync_missed:2026-11-30';
  if v_alert.delivery_state <> 'failed' or v_alert.last_error <> 'expired_undelivered' or v_alert.attempts <> 0 then
    raise exception 'FAIL: old pending alert should become failed/expired_undelivered, got state=% err=% attempts=%',
      v_alert.delivery_state, v_alert.last_error, v_alert.attempts;
  end if;

  select * into v_alert from public.google_reviews_alert_log where alert_key = 'sync_missed:2026-11-29';
  if v_alert.delivery_state <> 'failed' or v_alert.last_error <> 'http_502: bad gateway' then
    raise exception 'FAIL: old failed alert should keep its real last_error, got state=% err=%',
      v_alert.delivery_state, v_alert.last_error;
  end if;

  -- 12. In-flight alert row with no pg_net response after 10 minutes -> failed / no_response
  delete from public.google_reviews_alert_log;
  insert into public.google_reviews_alert_log (alert_key, alert_type, subject, body, delivery_state, attempts, request_id, last_attempt_at, next_attempt_at, created_at, updated_at)
  values ('sync_missed:2026-12-04', 'sync_missed', 'In-flight', 'Body', 'pending', 1, 900099, '2026-12-04T16:00:00Z'::timestamptz, '2026-12-04T17:00:00Z'::timestamptz, '2026-12-04T16:00:00Z'::timestamptz, '2026-12-04T16:00:00Z'::timestamptz);

  perform public.process_google_reviews_alerts('2026-12-04T16:15:00Z'::timestamptz);

  select * into v_alert from public.google_reviews_alert_log where alert_key = 'sync_missed:2026-12-04';
  if v_alert.delivery_state <> 'failed' or v_alert.last_error <> 'no_response' or v_alert.request_id is not null then
    raise exception 'FAIL: in-flight alert >10m with no response should become failed/no_response with request_id=null, got state=% err=% req=%',
      v_alert.delivery_state, v_alert.last_error, v_alert.request_id;
  end if;

  -- ALWAYS roll back everything!
  raise exception 'ROLLBACK_OK: all 12 preview verification checks passed (real_before=%, real_stale_before=%, real_after=%)',
    v_real_before, v_real_stale_before, v_real_after;
end;
$$;
