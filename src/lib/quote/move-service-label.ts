import { SERVICES } from "@/lib/services";
import type { MoveDirection, MovePackageLevel } from "@/lib/pricing/types";

/** Inclusions covered by the Complete move level (not separate add-ons). */
export const COMPLETE_MOVE_INCLUDES =
  "includes refrigerator, oven, and inside cabinets / kitchen appliances";

function directionNoun(direction: MoveDirection | null | undefined): "Move-In" | "Move-Out" | null {
  if (direction === "move_in") return "Move-In";
  if (direction === "move_out") return "Move-Out";
  return null;
}

function baseMoveName(direction: MoveDirection | null | undefined): string {
  const noun = directionNoun(direction);
  if (noun) return `${noun} Cleaning`;
  const catalog = SERVICES.find((service) => service.id === "move");
  return catalog?.name ?? "Move-In/Move-Out Cleaning";
}

/**
 * Customer- and admin-facing service line for any cleaning type.
 * For move cleans, Basic/Complete is the service LEVEL — never an add-on.
 *
 * Examples:
 * - Move-Out Cleaning — Complete (includes refrigerator, oven, and inside cabinets / kitchen appliances)
 * - Move-In Cleaning — Basic
 * - Standard Cleaning
 */
export function formatCleaningServiceLabel(input: {
  cleaningType: string | null | undefined;
  moveDirection?: MoveDirection | null;
  movePackageLevel?: MovePackageLevel | null;
  /** When false, omit the Complete inclusions parenthetical (admin short labels). Default true. */
  includeCompleteNote?: boolean;
}): string {
  const cleaningType = input.cleaningType;
  if (!cleaningType) return "—";
  if (cleaningType !== "move") {
    const service = SERVICES.find((s) => s.id === cleaningType);
    return service?.name ?? cleaningType;
  }

  const level = input.movePackageLevel ?? "basic";
  const base = baseMoveName(input.moveDirection);
  if (level === "complete") {
    const withLevel = `${base} — Complete`;
    if (input.includeCompleteNote === false) return withLevel;
    return `${withLevel} (${COMPLETE_MOVE_INCLUDES})`;
  }
  return `${base} — Basic`;
}

/**
 * True when the Complete upgrade dollar amount is configured and positive.
 * Zero / null / NaN means the price is not configured for display.
 */
export function isConfiguredCompleteUpgradeAmount(upgradeAmount: number | null | undefined): boolean {
  return typeof upgradeAmount === "number" && Number.isFinite(upgradeAmount) && upgradeAmount > 0;
}

/**
 * Admin price-breakdown line for the Complete move level upgrade.
 *
 * - Configured positive amount: "Complete move-out level: +$65.00 (included)"
 * - Not configured + agreed/confirmed: "Complete move-out level: Included in agreed price"
 * - Not configured otherwise: "Complete move-out level: Requires review"
 *
 * Never emits "+$—" or "+$0.00 (included)".
 */
export function formatAdminCompleteMoveLevelLine(input: {
  moveDirection?: MoveDirection | null;
  upgradeAmount: number | null;
  /** True when Complete is confirmed as part of an agreed price (no separate $ to show). */
  includedInAgreedPrice?: boolean;
}): string {
  const noun = directionNoun(input.moveDirection);
  const levelWord = noun ? `${noun.toLowerCase()} level` : "move-in/move-out level";
  const prefix = `Complete ${levelWord}`;

  if (isConfiguredCompleteUpgradeAmount(input.upgradeAmount)) {
    return `${prefix}: +$${input.upgradeAmount!.toFixed(2)} (included)`;
  }
  if (input.includedInAgreedPrice) {
    return `${prefix}: Included in agreed price`;
  }
  return `${prefix}: Requires review`;
}

/** Resolve move direction / level from a pricing snapshot-like object. */
export function moveLevelFromSnapshot(snapshot: {
  input?: { cleaningType?: string | null; moveDirection?: MoveDirection | null; movePackageLevel?: MovePackageLevel | null } | null;
  result?: { moveDirection?: MoveDirection | null; movePackageLevel?: MovePackageLevel | null; moveCompleteUpgrade?: number | null } | null;
} | null | undefined): {
  cleaningType: string | null;
  moveDirection: MoveDirection | null;
  movePackageLevel: MovePackageLevel | null;
  moveCompleteUpgrade: number | null;
} {
  const input = snapshot?.input ?? null;
  const result = snapshot?.result ?? null;
  const cleaningType = input?.cleaningType ?? null;
  if (cleaningType !== "move") {
    return { cleaningType, moveDirection: null, movePackageLevel: null, moveCompleteUpgrade: null };
  }
  const moveDirection = input?.moveDirection ?? result?.moveDirection ?? null;
  const movePackageLevel = input?.movePackageLevel ?? result?.movePackageLevel ?? "basic";
  const rawUpgrade =
    movePackageLevel === "complete" && typeof result?.moveCompleteUpgrade === "number"
      ? result.moveCompleteUpgrade
      : null;
  // Treat 0 / non-positive as unconfigured for display callers.
  const moveCompleteUpgrade = isConfiguredCompleteUpgradeAmount(rawUpgrade) ? rawUpgrade : null;
  return { cleaningType, moveDirection, movePackageLevel, moveCompleteUpgrade };
}
