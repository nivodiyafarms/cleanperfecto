import type {
  AddOnId,
  MovePackageLevel,
  OutdoorSelection,
  QuantifiedAddOnSelection,
  SpecialRoomId,
} from "@/lib/pricing/types";
import type { InstantQuoteRawInput } from "@/lib/instant-quote/types";
import type { PostEstimateDetails, WizardFormState } from "./wizard-types";

/** Fixed — the currently supported operational area is DFW, Texas; never re-typed by the customer. */
const FIXED_STATE = "TX";

/**
 * Every Phase 1 wizard submission is an ordinary (non-prepaid), one-time
 * quote — no customer-facing package toggle or frequency picker exists on
 * Step 1 (owner-approved 2026-08-19; see wizard-types.ts). frequency/
 * isPrepaidPackage/visitCount are fixed at the backend's own ordinary-quote
 * values, hardcoded here rather than read from any (now nonexistent)
 * client field; the trusted core's frequency/package support itself is
 * untouched, just not reachable from this UI yet. Recurring frequency is
 * chosen later, during Booking & Payment.
 */
const ORDINARY_FREQUENCY: InstantQuoteRawInput["frequency"] = "one_time";
const ORDINARY_VISIT_COUNT = 1;

export interface AddOnSelection {
  addOnIds: AddOnId[];
  /** Optional dedicated Game Room / Media-Theater Room selections. */
  specialRooms?: SpecialRoomId[];
  /** Only meaningful when formState.cleaningType === "move"; defaults to "basic" when omitted. */
  movePackageLevel?: MovePackageLevel;
  outdoorSelection?: OutdoorSelection;
  quantifiedAddOns?: QuantifiedAddOnSelection[];
}

export const EMPTY_ADD_ON_SELECTION: AddOnSelection = { addOnIds: [] };

/**
 * Maps the wizard's local form state into the exact public payload shape
 * both submitInstantQuoteRequest and previewInstantQuoteCustomization
 * expect. Never includes any authoritative field (no price, no discount,
 * no eligibility, no entryChannel, no asOf) — InstantQuoteRawInput has no
 * such fields to set even if this tried to.
 */
export function mapWizardFormToRawInput(
  formState: WizardFormState,
  addOnSelection: AddOnSelection = EMPTY_ADD_ON_SELECTION,
  postEstimate?: Pick<PostEstimateDetails, "leadSource" | "leadSourceDetail">,
  /** Optional short note about an unusual home layout — saved to quote_requests.message. */
  layoutNote?: string
): InstantQuoteRawInput {
  const squareFeet = parseSquareFeet(formState.squareFeet);
  const addressLine2 = formState.addressLine2.trim();
  const email = formState.email.trim();
  const leadSourceDetail = postEstimate?.leadSourceDetail.trim();
  const message = layoutNote?.trim();

  return {
    propertyType: formState.propertyType,
    cleaningType: formState.cleaningType,
    condition: formState.condition,
    rooms: {
      bedrooms: formState.bedrooms,
      fullBathrooms: formState.fullBathrooms,
      halfBathrooms: formState.halfBathrooms,
    },
    squareFeet: squareFeet ?? undefined,
    frequency: ORDINARY_FREQUENCY,
    isPrepaidPackage: false,
    visitCount: ORDINARY_VISIT_COUNT,
    addOnIds: addOnSelection.addOnIds,
    specialRooms: addOnSelection.specialRooms,
    movePackageLevel: formState.cleaningType === "move" ? addOnSelection.movePackageLevel : undefined,
    moveDirection: formState.cleaningType === "move" ? formState.moveDirection : undefined,
    outdoorSelection: addOnSelection.outdoorSelection,
    quantifiedAddOns: addOnSelection.quantifiedAddOns,

    name: formState.firstName.trim(),
    phone: formState.phone.trim(),
    email: email.length > 0 ? email : undefined,

    serviceAddress: {
      line1: formState.addressLine1.trim(),
      line2: addressLine2.length > 0 ? addressLine2 : undefined,
      city: formState.city.trim(),
      state: FIXED_STATE,
      zip: formState.zip.trim(),
    },

    leadSource: postEstimate?.leadSource
      ? postEstimate.leadSource
      : formState.leadSource
        ? formState.leadSource
        : undefined,
    leadSourceDetail: leadSourceDetail && leadSourceDetail.length > 0 ? leadSourceDetail : undefined,
    message: message && message.length > 0 ? message : undefined,
    referralCode: formState.referralCode.trim() || undefined,
  };
}

function parseSquareFeet(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed <= 0) return null;
  return parsed;
}
