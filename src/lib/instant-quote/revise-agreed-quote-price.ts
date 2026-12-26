import "server-only";

import { randomUUID } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { roundToCents } from "@/lib/pricing/money";
import type { AddOnId, QuantifiedAddOnSelection } from "@/lib/pricing/types";
import { AGREED_QUOTE_INVITATION_VALIDITY_DAYS } from "./agreed-quote-constants";
import {
  priceAgreedQuoteAddOns,
  readAgreedQuoteMeta,
  validateAgreedQuoteAddOns,
  type AgreedQuoteCustomAddOn,
  type AgreedQuoteSnapshotMeta,
} from "./agreed-quote-addons";
import type { AgreedQuoteInvitationRepository, AgreedQuoteInvitationRow } from "./agreed-quote-invitation-repository";
import { buildManualPricingSnapshot } from "./build-manual-pricing-snapshot";

export interface ReviseAgreedQuotePriceInput {
  invitationId: string;
  /** Revised negotiated SERVICE price (before separately-priced add-ons). */
  revisedBasePrice: number;
  revisionReason?: string | null;
  addOnIds: AddOnId[];
  quantifiedAddOns: QuantifiedAddOnSelection[];
  customAddOns: AgreedQuoteCustomAddOn[];
  createdByAdminUserId: string;
}

export type ReviseAgreedQuotePriceResult =
  | { ok: true; invitationId: string; quoteId: string; total: number }
  | { ok: false; reason: "not_found" | "not_editable" | "concurrent_revision" | "validation"; errors?: string[] };

export interface AgreedQuoteSourceQuote {
  id: string;
  row: Record<string, unknown>;
  pricingSnapshot: { input: Record<string, unknown>; result: Record<string, unknown>; agreedQuote?: unknown } | null;
}

export interface AgreedQuoteRevisionStore {
  loadQuote(quoteRequestId: string): Promise<AgreedQuoteSourceQuote | null>;
  /** Inserts a brand-new quote_requests row (never updates the original). */
  insertQuote(row: Record<string, unknown>): Promise<{ ok: true } | { ok: false; error: string }>;
  listRevisionsOf(invitationId: string): Promise<AgreedQuoteInvitationRow[]>;
  findRevisionChildren(invitationIds: string[]): Promise<AgreedQuoteInvitationRow[]>;
  cancelDuplicateRevision(invitationId: string, now: Date): Promise<void>;
}

export function createSupabaseAgreedQuoteRevisionStore(): AgreedQuoteRevisionStore {
  const supabase = createSupabaseAdminClient();
  const toRow = (row: Record<string, unknown>): AgreedQuoteInvitationRow => ({
    id: row.id as string,
    quoteRequestId: row.quote_request_id as string,
    customerId: row.customer_id as string,
    createdByAdminUserId: row.created_by_admin_user_id as string,
    status: row.status as AgreedQuoteInvitationRow["status"],
    clientRequestId: row.client_request_id as string,
    negotiationChannel: (row.negotiation_channel as AgreedQuoteInvitationRow["negotiationChannel"]) ?? null,
    negotiationNotes: (row.negotiation_notes as string | null) ?? null,
    agreedRequestedDate: (row.agreed_requested_date as string | null) ?? null,
    agreedRequestedStartTime: (row.agreed_requested_start_time as string | null) ?? null,
    resendCount: row.resend_count as number,
    lastSentAt: (row.last_sent_at as string | null) ?? null,
    expiresAt: row.expires_at as string,
    renewCount: row.renew_count as number,
    renewedAt: (row.renewed_at as string | null) ?? null,
    renewedByAdminUserId: (row.renewed_by_admin_user_id as string | null) ?? null,
    supersedesInvitationId: (row.supersedes_invitation_id as string | null) ?? null,
    supersededAt: (row.superseded_at as string | null) ?? null,
    bookingOrderId: (row.booking_order_id as string | null) ?? null,
    checkoutStartedAt: (row.checkout_started_at as string | null) ?? null,
    completedAt: (row.completed_at as string | null) ?? null,
    cancelledAt: (row.cancelled_at as string | null) ?? null,
    cancelledByAdminUserId: (row.cancelled_by_admin_user_id as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    referralCode: (row.referral_code as string | null) ?? null,
  });
  return {
    async loadQuote(quoteRequestId) {
      const { data, error } = await supabase.from("quote_requests").select("*").eq("id", quoteRequestId).maybeSingle();
      if (error) throw new Error(`[agreed-quote] revision source lookup failed: ${error.message}`);
      if (!data) return null;
      return { id: data.id, row: data as Record<string, unknown>, pricingSnapshot: data.pricing_snapshot ?? null };
    },
    async insertQuote(row) {
      const { error } = await supabase.from("quote_requests").insert(row);
      return error ? { ok: false, error: error.message } : { ok: true };
    },
    async listRevisionsOf(invitationId) {
      const { data, error } = await supabase.from("agreed_quote_invitations").select().eq("supersedes_invitation_id", invitationId);
      if (error) throw new Error(`[agreed-quote] revision lookup failed: ${error.message}`);
      return (data ?? []).map((r) => toRow(r as Record<string, unknown>));
    },
    async findRevisionChildren(invitationIds) {
      if (invitationIds.length === 0) return [];
      const { data, error } = await supabase.from("agreed_quote_invitations").select().in("supersedes_invitation_id", invitationIds);
      if (error) throw new Error(`[agreed-quote] revision lookup failed: ${error.message}`);
      return (data ?? []).map((r) => toRow(r as Record<string, unknown>));
    },
    async cancelDuplicateRevision(invitationId, now) {
      const { error } = await supabase
        .from("agreed_quote_invitations")
        .update({ status: "cancelled", cancelled_at: now.toISOString() })
        .eq("id", invitationId)
        .eq("status", "pending_send");
      if (error) throw new Error(`[agreed-quote] duplicate revision cleanup failed: ${error.message}`);
    },
  };
}

export type AgreedQuoteEditState = "editable_live" | "editable_preserved" | "checkout_in_progress" | "replaced" | "cancelled";

/**
 * Which revision behavior applies:
 * - pending_send/sent and not expired: supersede the original (old link stops working).
 * - expired (still pending_send/sent) or completed (accepted): keep the original unchanged, add a new revision.
 */
export function classifyAgreedQuoteForEdit(invitation: Pick<AgreedQuoteInvitationRow, "status" | "expiresAt">, now: Date): AgreedQuoteEditState {
  if (invitation.status === "superseded") return "replaced";
  if (invitation.status === "cancelled") return "cancelled";
  if (invitation.status === "checkout_in_progress") return "checkout_in_progress";
  if (invitation.status === "completed") return "editable_preserved";
  const expired = new Date(invitation.expiresAt).getTime() <= now.getTime();
  return expired ? "editable_preserved" : "editable_live";
}

export function isAgreedQuoteDeliveryActive(invitation: Pick<AgreedQuoteInvitationRow, "status" | "expiresAt">, now: Date): boolean {
  if (!["pending_send", "sent", "checkout_in_progress"].includes(invitation.status)) return false;
  return new Date(invitation.expiresAt).getTime() > now.getTime();
}

const COPIED_QUOTE_COLUMNS = [
  "name", "phone", "email", "zip", "property_type", "service_id", "preferred_date", "message",
  "customer_id", "lead_source", "lead_source_detail", "cleaning_type", "frequency", "is_prepaid_package",
  "visit_count", "bedrooms", "full_bathrooms", "half_bathrooms", "square_feet", "condition",
  "service_address_line1", "service_address_line2", "service_city", "service_state", "service_address_identity",
  "email_normalized", "phone_normalized", "referral_code",
] as const;

export async function reviseAgreedQuotePrice(
  invitationRepo: AgreedQuoteInvitationRepository,
  store: AgreedQuoteRevisionStore,
  input: ReviseAgreedQuotePriceInput,
  now: Date = new Date()
): Promise<ReviseAgreedQuotePriceResult> {
  const errors: string[] = [];
  if (!Number.isFinite(input.revisedBasePrice) || input.revisedBasePrice <= 0) errors.push("Enter a revised agreed price greater than $0.");
  const selection = { addOnIds: input.addOnIds, quantifiedAddOns: input.quantifiedAddOns, customAddOns: input.customAddOns };
  errors.push(...validateAgreedQuoteAddOns(selection));
  if (errors.length > 0) return { ok: false, reason: "validation", errors };

  const original = await invitationRepo.findAgreedQuoteInvitationById(input.invitationId);
  if (!original) return { ok: false, reason: "not_found" };
  const editState = classifyAgreedQuoteForEdit(original, now);
  if (editState !== "editable_live" && editState !== "editable_preserved") return { ok: false, reason: "not_editable" };

  // A preserved (expired/accepted) original keeps its status, so an existing
  // live revision is what blocks a second one.
  if (editState === "editable_preserved") {
    const existing = await store.listRevisionsOf(original.id);
    if (existing.some((r) => r.status !== "cancelled")) return { ok: false, reason: "concurrent_revision" };
  }

  const source = await store.loadQuote(original.quoteRequestId);
  if (!source || !source.pricingSnapshot) return { ok: false, reason: "not_found" };
  const sourceMeta = readAgreedQuoteMeta(source.pricingSnapshot);

  const priced = priceAgreedQuoteAddOns(selection);
  const sourceInput = source.pricingSnapshot.input as Record<string, unknown>;
  const calculationInput = {
    ...(sourceInput as object),
    addOnIds: selection.addOnIds,
    quantifiedAddOns: selection.quantifiedAddOns.filter((q) => q.quantity > 0),
  } as unknown as Parameters<typeof buildManualPricingSnapshot>[0]["calculationInput"];

  const result = buildManualPricingSnapshot({
    calculationInput,
    agreedTotal: roundToCents(input.revisedBasePrice),
    scopeAddOnIds: selection.addOnIds,
    asOf: now,
    additiveAddOns: priced,
  });

  const rootInvitationId = sourceMeta?.rootInvitationId ?? original.id;
  const meta: AgreedQuoteSnapshotMeta = {
    version: 1,
    baseAgreedPrice: roundToCents(input.revisedBasePrice),
    addOnPricing: "additive",
    pricedAddOns: priced.pricedAddOns,
    quantifiedAddOns: priced.quantifiedAddOns,
    customAddOns: priced.customAddOns,
    addOnsTotal: priced.addOnsTotal,
    revisionReason: input.revisionReason?.trim() ? input.revisionReason.trim() : null,
    parentInvitationId: original.id,
    rootInvitationId,
  };

  const quoteId = randomUUID();
  const newRow: Record<string, unknown> = { id: quoteId, entry_channel: "admin" };
  for (const column of COPIED_QUOTE_COLUMNS) {
    if (column in source.row) newRow[column] = source.row[column];
  }
  Object.assign(newRow, {
    estimate_type: "instant_range",
    pricing_version: result.pricingVersion,
    calculated_total: result.calculatedTotal,
    display_range_lower: result.range?.lower ?? null,
    display_range_upper: result.range?.upper ?? null,
    prepaid_package_total: result.prepaidPackageTotal,
    effective_price_per_visit: result.effectivePricePerVisit,
    has_starting_at_pricing: result.hasStartingAtPricing,
    manual_review_reasons: [],
    first_cleaning_offer_applied: false,
    pricing_snapshot: { input: calculationInput, result, agreedQuote: meta },
  });

  const inserted = await store.insertQuote(newRow);
  if (!inserted.ok) throw new Error(`[agreed-quote] revision quote insert failed: ${inserted.error}`);

  if (editState === "editable_live") {
    // Atomic compare-and-set: only one concurrent revision can move a
    // pending_send/sent invitation to superseded.
    const superseded = await invitationRepo.supersedeAgreedQuoteInvitation(original.id, now);
    if (!superseded) return { ok: false, reason: "concurrent_revision" };
  }

  const expiresAt = new Date(now.getTime() + AGREED_QUOTE_INVITATION_VALIDITY_DAYS * 24 * 60 * 60 * 1000);
  const revision = await invitationRepo.insertAgreedQuoteInvitation({
    quoteRequestId: quoteId,
    customerId: original.customerId,
    createdByAdminUserId: input.createdByAdminUserId,
    clientRequestId: randomUUID(),
    negotiationChannel: original.negotiationChannel,
    negotiationNotes: original.negotiationNotes,
    agreedRequestedDate: original.agreedRequestedDate,
    agreedRequestedStartTime: original.agreedRequestedStartTime,
    expiresAt: expiresAt.toISOString(),
    supersedesInvitationId: original.id,
    referralCode: original.referralCode ?? null,
  });

  if (editState === "editable_preserved") {
    // No status change on the original, so settle concurrent duplicates
    // deterministically: keep the earliest live revision, cancel the rest.
    const siblings = (await store.listRevisionsOf(original.id)).filter((r) => r.status !== "cancelled");
    if (siblings.length > 1) {
      const sorted = [...siblings].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
      const winner = sorted[0];
      for (const loser of sorted.slice(1)) await store.cancelDuplicateRevision(loser.id, now);
      if (winner.id !== revision.id) return { ok: false, reason: "concurrent_revision" };
    }
  }

  return { ok: true, invitationId: revision.id, quoteId, total: result.calculatedTotal };
}

export interface AgreedQuoteRevisionHistoryEntry {
  invitation: AgreedQuoteInvitationRow;
  total: number | null;
  revisionReason: string | null;
}

/** Walks the revision chain (parents and children) containing this invitation, oldest first. */
export async function loadAgreedQuoteRevisionHistory(
  invitationRepo: AgreedQuoteInvitationRepository,
  store: AgreedQuoteRevisionStore,
  invitationId: string
): Promise<AgreedQuoteRevisionHistoryEntry[]> {
  const start = await invitationRepo.findAgreedQuoteInvitationById(invitationId);
  if (!start) return [];
  let root = start;
  const seen = new Set<string>([root.id]);
  while (root.supersedesInvitationId && !seen.has(root.supersedesInvitationId)) {
    const parent = await invitationRepo.findAgreedQuoteInvitationById(root.supersedesInvitationId);
    if (!parent) break;
    root = parent;
    seen.add(root.id);
  }
  const chain: AgreedQuoteInvitationRow[] = [root];
  let frontier = [root.id];
  for (let depth = 0; depth < 50 && frontier.length > 0; depth++) {
    const children = (await store.findRevisionChildren(frontier)).filter((c) => !chain.some((x) => x.id === c.id));
    if (children.length === 0) break;
    chain.push(...children);
    frontier = children.map((c) => c.id);
  }
  chain.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const entries: AgreedQuoteRevisionHistoryEntry[] = [];
  for (const invitation of chain) {
    const quote = await store.loadQuote(invitation.quoteRequestId);
    const result = quote?.pricingSnapshot?.result as { calculatedTotal?: number; prepaidPackageTotal?: number | null } | undefined;
    entries.push({
      invitation,
      total: result ? (result.prepaidPackageTotal ?? result.calculatedTotal ?? null) : null,
      revisionReason: readAgreedQuoteMeta(quote?.pricingSnapshot)?.revisionReason ?? null,
    });
  }
  return entries;
}

/** The newest revision in the chain that is still usable (not cancelled), for the "go to latest revision" link. */
export function latestAgreedQuoteRevision(history: AgreedQuoteRevisionHistoryEntry[]): AgreedQuoteInvitationRow | null {
  const live = history.filter((e) => e.invitation.status !== "cancelled");
  return live.length > 0 ? live[live.length - 1].invitation : null;
}
