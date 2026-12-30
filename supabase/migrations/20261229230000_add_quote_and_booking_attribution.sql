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
--
-- Non-null attribution must be a JSON object with required version (number 1),
-- channel (string allowlist), and firstVisitAt (non-empty string). Optional
-- campaign fields must be string or JSON null when present. Unexpected keys
-- are rejected via jsonb - text[] (no subqueries — illegal in CHECK). SQL
-- NULL column values are accepted; scalar/array/JSON-null jsonb values are
-- rejected. The object branch uses IS TRUE so UNKNOWN never passes CHECK.
-- jsonb_typeof (not ->> alone) prevents SQL NULL from bypassing required fields.
-- ============================================================================

-- Short transaction-local lock wait so a stuck lock fails fast rather than
-- hanging the migration runner. Supabase applies each migration in a
-- transaction, so SET LOCAL lasts only for this file.
set local lock_timeout = '5s';

alter table public.quote_requests
  add column if not exists attribution jsonb;

alter table public.booking_orders
  add column if not exists attribution jsonb;

comment on column public.quote_requests.attribution is
  'First-touch marketing attribution (UTM, gclid, referring domain, landing path, classified channel). Nullable; never backfilled. Distinct from lead_source and referral_code. Written once at quote insert for website submissions; admin-created quotes stay null.';

comment on column public.booking_orders.attribution is
  'Copy of the source quote_requests.attribution at booking creation. Nullable; never overwritten after insert. Distinct from referral_code_id / referral_id.';

-- Shared predicate: SQL NULL column is accepted; any non-null value must be a
-- tightly validated object. Required keys use jsonb_typeof so JSON null /
-- wrong types cannot sneak past. Optional keys, when present, must be string
-- or JSON null with length bounds. Unexpected keys are rejected with the
-- jsonb - text[] operator (subqueries are illegal in CHECK constraints).
-- The object branch is wrapped in `IS TRUE` so UNKNOWN never passes CHECK.
alter table public.quote_requests
  drop constraint if exists quote_requests_attribution_check;

alter table public.quote_requests
  add constraint quote_requests_attribution_check
  check (
    attribution is null
    or (
      (
        jsonb_typeof(attribution) = 'object'
        and attribution ?& array['version', 'channel', 'firstVisitAt']
        and jsonb_typeof(attribution->'version') = 'number'
        and (attribution->'version') = '1'::jsonb
        and jsonb_typeof(attribution->'channel') = 'string'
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
        and jsonb_typeof(attribution->'firstVisitAt') = 'string'
        and char_length(attribution->>'firstVisitAt') between 1 and 40
        and (
          not (attribution ? 'utmSource')
          or jsonb_typeof(attribution->'utmSource') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'utmSource') is distinct from 'string'
          or char_length(attribution->>'utmSource') <= 120
        )
        and (
          not (attribution ? 'utmMedium')
          or jsonb_typeof(attribution->'utmMedium') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'utmMedium') is distinct from 'string'
          or char_length(attribution->>'utmMedium') <= 120
        )
        and (
          not (attribution ? 'utmCampaign')
          or jsonb_typeof(attribution->'utmCampaign') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'utmCampaign') is distinct from 'string'
          or char_length(attribution->>'utmCampaign') <= 120
        )
        and (
          not (attribution ? 'utmTerm')
          or jsonb_typeof(attribution->'utmTerm') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'utmTerm') is distinct from 'string'
          or char_length(attribution->>'utmTerm') <= 120
        )
        and (
          not (attribution ? 'utmContent')
          or jsonb_typeof(attribution->'utmContent') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'utmContent') is distinct from 'string'
          or char_length(attribution->>'utmContent') <= 120
        )
        and (
          not (attribution ? 'gclid')
          or jsonb_typeof(attribution->'gclid') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'gclid') is distinct from 'string'
          or char_length(attribution->>'gclid') <= 150
        )
        and (
          not (attribution ? 'referringDomain')
          or jsonb_typeof(attribution->'referringDomain') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'referringDomain') is distinct from 'string'
          or char_length(attribution->>'referringDomain') <= 120
        )
        and (
          not (attribution ? 'landingPath')
          or jsonb_typeof(attribution->'landingPath') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'landingPath') is distinct from 'string'
          or char_length(attribution->>'landingPath') between 1 and 200
        )
        and (
          attribution - array[
            'version',
            'channel',
            'utmSource',
            'utmMedium',
            'utmCampaign',
            'utmTerm',
            'utmContent',
            'gclid',
            'referringDomain',
            'landingPath',
            'firstVisitAt'
          ]::text[]
        ) = '{}'::jsonb
      ) is true
    )
  );

alter table public.booking_orders
  drop constraint if exists booking_orders_attribution_check;

alter table public.booking_orders
  add constraint booking_orders_attribution_check
  check (
    attribution is null
    or (
      (
        jsonb_typeof(attribution) = 'object'
        and attribution ?& array['version', 'channel', 'firstVisitAt']
        and jsonb_typeof(attribution->'version') = 'number'
        and (attribution->'version') = '1'::jsonb
        and jsonb_typeof(attribution->'channel') = 'string'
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
        and jsonb_typeof(attribution->'firstVisitAt') = 'string'
        and char_length(attribution->>'firstVisitAt') between 1 and 40
        and (
          not (attribution ? 'utmSource')
          or jsonb_typeof(attribution->'utmSource') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'utmSource') is distinct from 'string'
          or char_length(attribution->>'utmSource') <= 120
        )
        and (
          not (attribution ? 'utmMedium')
          or jsonb_typeof(attribution->'utmMedium') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'utmMedium') is distinct from 'string'
          or char_length(attribution->>'utmMedium') <= 120
        )
        and (
          not (attribution ? 'utmCampaign')
          or jsonb_typeof(attribution->'utmCampaign') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'utmCampaign') is distinct from 'string'
          or char_length(attribution->>'utmCampaign') <= 120
        )
        and (
          not (attribution ? 'utmTerm')
          or jsonb_typeof(attribution->'utmTerm') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'utmTerm') is distinct from 'string'
          or char_length(attribution->>'utmTerm') <= 120
        )
        and (
          not (attribution ? 'utmContent')
          or jsonb_typeof(attribution->'utmContent') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'utmContent') is distinct from 'string'
          or char_length(attribution->>'utmContent') <= 120
        )
        and (
          not (attribution ? 'gclid')
          or jsonb_typeof(attribution->'gclid') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'gclid') is distinct from 'string'
          or char_length(attribution->>'gclid') <= 150
        )
        and (
          not (attribution ? 'referringDomain')
          or jsonb_typeof(attribution->'referringDomain') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'referringDomain') is distinct from 'string'
          or char_length(attribution->>'referringDomain') <= 120
        )
        and (
          not (attribution ? 'landingPath')
          or jsonb_typeof(attribution->'landingPath') in ('string', 'null')
        )
        and (
          jsonb_typeof(attribution->'landingPath') is distinct from 'string'
          or char_length(attribution->>'landingPath') between 1 and 200
        )
        and (
          attribution - array[
            'version',
            'channel',
            'utmSource',
            'utmMedium',
            'utmCampaign',
            'utmTerm',
            'utmContent',
            'gclid',
            'referringDomain',
            'landingPath',
            'firstVisitAt'
          ]::text[]
        ) = '{}'::jsonb
      ) is true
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
