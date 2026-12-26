import { notFound } from "next/navigation";
import Link from "next/link";
import ActionForm from "@/components/admin/ActionForm";
import { getAgreedQuoteInvitationDetail } from "@/lib/admin/queries/agreed-quote-invitations";
import { formatMoney } from "@/lib/admin/format";
import { requireAdmin } from "@/lib/admin/require-admin";
import { hasCapability } from "@/lib/admin/rbac/capabilities";
import { createSupabaseAgreedQuoteInvitationRepository } from "@/lib/instant-quote/supabase-agreed-quote-invitation-repository";
import { cancelAgreedQuoteInvitationAction, renewAgreedQuoteInvitationAction } from "@/lib/admin/actions/agreed-quote-actions";
import CardOnFileBadge from "@/components/admin/CardOnFileBadge";
import { customerHasCardOnFile } from "@/lib/admin/card-on-file";

import AgreedQuoteShareActions from "@/components/admin/AgreedQuoteShareActions";
import AgreedQuoteEditPriceForm from "@/components/admin/AgreedQuoteEditPriceForm";
import { isAgreedQuoteSmsConfigured } from "@/lib/admin/actions/agreed-quote-actions";
import { describeAgreedQuoteAddOns, readAgreedQuoteMeta } from "@/lib/instant-quote/agreed-quote-addons";
import {
  classifyAgreedQuoteForEdit,
  createSupabaseAgreedQuoteRevisionStore,
  isAgreedQuoteDeliveryActive,
  latestAgreedQuoteRevision,
  loadAgreedQuoteRevisionHistory,
} from "@/lib/instant-quote/revise-agreed-quote-price";

interface PageProps {
  params: Promise<{ invitationId: string }>;
  searchParams: Promise<{ created?: string; revised?: string }>;
}

export default async function AdminAgreedQuoteDetailPage({ params, searchParams }: PageProps) {
  const { invitationId } = await params;
  const { created, revised } = await searchParams;
  const admin = await requireAdmin();
  const invitation = await getAgreedQuoteInvitationDetail(invitationId);
  if (!invitation) notFound();

  const canCreate = hasCapability(admin.role, "create_agreed_quote");
  const hasLiveAttempt = await createSupabaseAgreedQuoteInvitationRepository().hasLivePaymentAttemptForBookingOrder(invitation.bookingOrderId);

  const isPrepaidPackage = invitation.calculationInput.isPrepaidPackage;
  const canRenew = canCreate && !["completed", "cancelled", "superseded"].includes(invitation.status);
  const now = new Date();
  const editState = classifyAgreedQuoteForEdit(invitation, now);
  const revisionStore = createSupabaseAgreedQuoteRevisionStore();
  const history = await loadAgreedQuoteRevisionHistory(createSupabaseAgreedQuoteInvitationRepository(), revisionStore, invitation.id);
  const hasNewerRevision = history.some(
    (entry) => entry.invitation.supersedesInvitationId === invitation.id && entry.invitation.status !== "cancelled"
  );
  const canEditPrice = canCreate && (editState === "editable_live" || editState === "editable_preserved") && !hasNewerRevision;
  const latest = latestAgreedQuoteRevision(history);
  const sourceQuote = await revisionStore.loadQuote(invitation.quoteRequestId);
  const meta = readAgreedQuoteMeta(sourceQuote?.pricingSnapshot);
  const addOnLines = describeAgreedQuoteAddOns(meta);
  const legacyIncludedAddOns =
    !meta || meta.addOnPricing === "included"
      ? (isPrepaidPackage ? invitation.calculationResult.packageManualQuoteAddOns : invitation.calculationResult.manualQuoteAddOns).map((a) => a.label)
      : [];
  const currentTotal = isPrepaidPackage ? (invitation.calculationResult.prepaidPackageTotal ?? invitation.calculationResult.calculatedTotal) : invitation.calculationResult.calculatedTotal;
  const deliveryActive = canCreate && isAgreedQuoteDeliveryActive(invitation, now);
  const smsConfigured = await isAgreedQuoteSmsConfigured();
  const expired = new Date(invitation.expiresAt).getTime() <= now.getTime();
  const canCancel = canCreate && ["pending_send", "sent", "checkout_in_progress"].includes(invitation.status) && !(invitation.status === "checkout_in_progress" && hasLiveAttempt);

  return (
    <div>
      <Link href="/admin/agreed-quotes" className="text-sm text-muted hover:text-foreground">
        ← Agreed Quotes
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold text-foreground">{invitation.customerName}</h1>
        <CardOnFileBadge cardOnFile={await customerHasCardOnFile(invitation.customerId)} />
      </div>
      <p className="text-sm text-muted">{invitation.customerEmail ?? "No email on file"}</p>

      {(created || revised) && (
        <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800" role="status">
          {revised ? "Revised quote created. Nothing has been sent yet — share it below when you're ready." : "Agreed quote created. Nothing has been sent yet — share it below when you're ready."}
        </p>
      )}

      <div className="mt-6 rounded-2xl border border-border bg-surface p-6">
        <h2 className="text-sm font-semibold text-foreground">Agreed scope &amp; price</h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-muted">Cleaning type</dt>
            <dd className="text-foreground">{invitation.cleaningType}</dd>
          </div>
          <div>
            <dt className="text-muted">Frequency</dt>
            <dd className="text-foreground">{invitation.calculationInput.frequency}</dd>
          </div>
          {isPrepaidPackage ? (
            <>
              <div>
                <dt className="text-muted">Price per visit</dt>
                <dd className="text-foreground">{formatMoney(invitation.calculationResult.effectivePricePerVisit ?? 0)}</dd>
              </div>
              <div>
                <dt className="text-muted">Total for {invitation.calculationInput.visitCount} prepaid visits</dt>
                <dd className="text-foreground font-medium">{formatMoney(invitation.calculationResult.prepaidPackageTotal ?? 0)}</dd>
              </div>
            </>
          ) : (
            <div>
              <dt className="text-muted">Agreed price</dt>
              <dd className="text-foreground font-medium">{formatMoney(invitation.calculationResult.calculatedTotal)}</dd>
            </div>
          )}
          <div>
            <dt className="text-muted">Status</dt>
            <dd className="text-foreground">{invitation.status}</dd>
          </div>
          <div>
            <dt className="text-muted">Expires</dt>
            <dd className="text-foreground">{new Date(invitation.expiresAt).toLocaleString()}</dd>
          </div>
          {invitation.negotiationChannel && (
            <div>
              <dt className="text-muted">Negotiated via</dt>
              <dd className="text-foreground">{invitation.negotiationChannel}</dd>
            </div>
          )}
          {invitation.bookingOrderId && (
            <div>
              <dt className="text-muted">Booking order</dt>
              <dd className="text-foreground">{invitation.bookingOrderId}</dd>
            </div>
          )}
        </dl>
        {meta && meta.addOnPricing === "additive" && meta.addOnsTotal > 0 && (
          <p className="mt-3 text-sm text-muted">Agreed service price {formatMoney(meta.baseAgreedPrice)} + add-ons {formatMoney(meta.addOnsTotal)}</p>
        )}
        {addOnLines.length > 0 && (
          <div className="mt-3 text-sm">
            <p className="text-muted">Add-ons</p>
            <ul className="mt-1 space-y-0.5">
              {addOnLines.map((line, i) => (
                <li key={i} className="flex justify-between gap-3 text-foreground">
                  <span>{line.label}</span>
                  {line.amount !== null && <span>{formatMoney(line.amount)}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {addOnLines.length === 0 && legacyIncludedAddOns.length > 0 && (
          <p className="mt-3 text-sm text-muted">Included in this scope: {legacyIncludedAddOns.join(", ")}</p>
        )}
        {meta?.revisionReason && <p className="mt-3 text-sm text-muted">Revision reason: {meta.revisionReason}</p>}
        {invitation.negotiationNotes && <p className="mt-3 text-sm text-muted">{invitation.negotiationNotes}</p>}
        <p className="mt-3 text-xs text-muted">
          Resent {invitation.resendCount} time(s){invitation.lastSentAt ? `, last sent ${new Date(invitation.lastSentAt).toLocaleString()}` : ""}. Renewed{" "}
          {invitation.renewCount} time(s).
        </p>
      </div>

      <div className="mt-6 flex flex-wrap gap-3">

        {canRenew && (
          <ActionForm action={renewAgreedQuoteInvitationAction}>
            <input type="hidden" name="invitationId" value={invitation.id} />
            <label className="mb-2 flex items-center gap-2 text-xs text-muted">
              <input type="checkbox" name="confirmedPriceAndAvailability" required />
              I&apos;ve reviewed this price and availability — still accurate
            </label>
            <button type="submit" className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-background-alt">
              Renew
            </button>
          </ActionForm>
        )}

        {canEditPrice && (
          <AgreedQuoteEditPriceForm
            invitationId={invitation.id}
            currentTotal={currentTotal}
            defaultBasePrice={meta && meta.addOnPricing === "additive" ? meta.baseAgreedPrice : currentTotal}
            addOnDefaults={
              meta && meta.addOnPricing === "additive"
                ? {
                    addOnIds: meta.pricedAddOns.map((l) => l.id),
                    quantified: Object.fromEntries(meta.quantifiedAddOns.map((l) => [l.id, l.quantity ?? 0])),
                    customAddOns: meta.customAddOns,
                  }
                : undefined
            }
            legacyIncludedAddOns={legacyIncludedAddOns}
          />
        )}

        {canCancel && (
          <ActionForm action={cancelAgreedQuoteInvitationAction}>
            <input type="hidden" name="invitationId" value={invitation.id} />
            <button type="submit" className="rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50">
              Cancel
            </button>
          </ActionForm>
        )}
      </div>
          {canCreate && (editState === "replaced" || editState === "cancelled") && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {editState === "replaced" ? "This quote was replaced by a revision, so its price can't be edited." : "This invitation was cancelled, so its price can't be edited."}{" "}
          {latest && latest.id !== invitation.id ? (
            <Link href={`/admin/agreed-quotes/${latest.id}`} className="font-medium underline">
              Open the latest revision
            </Link>
          ) : null}
        </div>
      )}
      {canCreate && hasNewerRevision && (editState === "editable_preserved" || editState === "editable_live") && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          A revised quote already exists for this offer, so its price can&apos;t be edited here.{" "}
          {latest && latest.id !== invitation.id ? (
            <Link href={`/admin/agreed-quotes/${latest.id}`} className="font-medium underline">
              Open the latest revision
            </Link>
          ) : null}
        </div>
      )}
      {canCreate && editState === "checkout_in_progress" && (
        <p className="mt-4 text-sm text-muted">The customer is in the middle of accepting this offer, so its price can&apos;t be edited right now.</p>
      )}

      <AgreedQuoteShareActions
        invitationId={invitation.id}
        active={deliveryActive}
        smsConfigured={smsConfigured}
        inactiveReason={
          invitation.status === "completed"
            ? "This offer was already accepted, so it can't be shared again."
            : invitation.status === "superseded"
              ? "This offer was replaced by a revision — share the latest revision instead."
              : invitation.status === "cancelled"
                ? "This invitation was cancelled."
                : expired
                  ? "This offer has expired. Renew it to share it again, or create a revised quote."
                  : undefined
        }
      />

      {history.length > 1 && (
        <section className="mt-6 rounded-2xl border border-border bg-surface p-6">
          <h2 className="text-sm font-semibold text-foreground">Revision history</h2>
          <ul className="mt-3 divide-y divide-border text-sm">
            {history.map((entry, index) => (
              <li key={entry.invitation.id} className={`flex flex-wrap items-center justify-between gap-2 py-2 ${latest && latest.id === entry.invitation.id ? "font-semibold" : ""}`}>
                <span>
                  {index === 0 ? "Original" : `Revision ${index}`}
                  {entry.invitation.id === invitation.id ? " (viewing)" : ""}
                  {latest && latest.id === entry.invitation.id ? " — latest" : ""}
                  {entry.revisionReason ? ` · ${entry.revisionReason}` : ""}
                </span>
                <span className="flex items-center gap-3">
                  <span>{entry.total !== null ? formatMoney(entry.total) : "—"}</span>
                  <span className="text-muted">{entry.invitation.status}</span>
                  {entry.invitation.id !== invitation.id && (
                    <Link href={`/admin/agreed-quotes/${entry.invitation.id}`} className="text-secondary hover:underline">
                      View
                    </Link>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
