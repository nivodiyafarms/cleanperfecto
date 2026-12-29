-- ============================================================================
-- Migration: additive marketing attribution JSONB on quotes and bookings
--
-- AUTHORED ONLY. Do NOT apply to Preview or Production from this PR's agent.
-- Owner process: apply to Preview (pitvmtsenkcuapixrilg) first, verify schema
-- + synthetic quote/booking rows, then apply the identical file to Production
-- (numabqpfnigejtdwpxng) through the approved release process before merging
-- dependent application code.
--
-- Adds nullable `attribution` jsonb to quote_requests and booking_orders.
-- No historical backfill. Existing RLS / grants unchanged — service_role
-- already owns writes; anon/authenticated gain no new privileges. A
-- write-once trigger prevents overwriting a non-null attribution value
-- during customization, checkout, or payment updates.
-- ============================================================================

alter table public.quote_requests
  add column if not exists attribution jsonb;

alter table public.booking_orders
  add column if not exists attribution jsonb;

comment on column public.quote_requests.attribution is
  'First-touch marketing attribution (UTM, gclid, referring domain, landing path, classified channel). Nullable; never backfilled. Distinct from lead_source and referral_code. Written once at quote insert for website submissions; admin-created quotes stay null.';

comment on column public.booking_orders.attribution is
  'Copy of the source quote_requests.attribution at booking creation. Nullable; never overwritten after insert. Distinct from referral_code_id / referral_id.';

-- Structural validation: null OR a versioned object with required keys and
-- bounded string lengths. Channel must be one of the approved machine ids.
alter table public.quote_requests
  drop constraint if exists quote_requests_attribution_check;

alter table public.quote_requests
  add constraint quote_requests_attribution_check
  check (
    attribution is null
    or (
      jsonb_typeof(attribution) = 'object'
      and (attribution->>'version') = '1'
      and (attribution->>'channel') in (
        'google_ads',
        'paid',
        'google_business_profile',
        'google_organic',
        'social',
        'offline',
        'referral_website',
        'direct_unknown'
      )
      and (attribution ? 'firstVisitAt')
      and char_length(coalesce(attribution->>'firstVisitAt', '')) between 1 and 40
      and char_length(coalesce(attribution->>'utmSource', '')) <= 120
      and char_length(coalesce(attribution->>'utmMedium', '')) <= 120
      and char_length(coalesce(attribution->>'utmCampaign', '')) <= 120
      and char_length(coalesce(attribution->>'utmTerm', '')) <= 120
      and char_length(coalesce(attribution->>'utmContent', '')) <= 120
      and char_length(coalesce(attribution->>'gclid', '')) <= 150
      and char_length(coalesce(attribution->>'referringDomain', '')) <= 120
      and char_length(coalesce(attribution->>'landingPath', '')) <= 200
    )
  );

alter table public.booking_orders
  drop constraint if exists booking_orders_attribution_check;

alter table public.booking_orders
  add constraint booking_orders_attribution_check
  check (
    attribution is null
    or (
      jsonb_typeof(attribution) = 'object'
      and (attribution->>'version') = '1'
      and (attribution->>'channel') in (
        'google_ads',
        'paid',
        'google_business_profile',
        'google_organic',
        'social',
        'offline',
        'referral_website',
        'direct_unknown'
      )
      and (attribution ? 'firstVisitAt')
      and char_length(coalesce(attribution->>'firstVisitAt', '')) between 1 and 40
      and char_length(coalesce(attribution->>'utmSource', '')) <= 120
      and char_length(coalesce(attribution->>'utmMedium', '')) <= 120
      and char_length(coalesce(attribution->>'utmCampaign', '')) <= 120
      and char_length(coalesce(attribution->>'utmTerm', '')) <= 120
      and char_length(coalesce(attribution->>'utmContent', '')) <= 120
      and char_length(coalesce(attribution->>'gclid', '')) <= 150
      and char_length(coalesce(attribution->>'referringDomain', '')) <= 120
      and char_length(coalesce(attribution->>'landingPath', '')) <= 200
    )
  );

-- Write-once: once attribution is non-null, it must not change (including
-- to null). Setting null → value on a historical row is also blocked so
-- we never invent backfill through ordinary updates — only INSERT may set it.
create or replace function public.protect_attribution_write_once()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' then
    if old.attribution is distinct from new.attribution then
      if old.attribution is not null then
        raise exception 'attribution is write-once and cannot be changed once set';
      end if;
      -- old is null and new is not: still refuse on UPDATE so attribution
      -- can only be set at INSERT time (quote submit / booking create).
      raise exception 'attribution can only be set at insert time';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists quote_requests_protect_attribution on public.quote_requests;
create trigger quote_requests_protect_attribution
  before update on public.quote_requests
  for each row
  execute function public.protect_attribution_write_once();

drop trigger if exists booking_orders_protect_attribution on public.booking_orders;
create trigger booking_orders_protect_attribution
  before update on public.booking_orders
  for each row
  execute function public.protect_attribution_write_once();

comment on function public.protect_attribution_write_once() is
  'Rejects any UPDATE that changes attribution on quote_requests or booking_orders. Attribution is insert-only.';
