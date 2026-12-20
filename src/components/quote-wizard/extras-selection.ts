import type { CleaningType } from "@/lib/pricing/types";
import type { PricingSnapshotLike } from "@/lib/quote/extras-lines";
import { EMPTY_ADD_ON_SELECTION, type AddOnSelection } from "./map-form-to-raw-input";

/**
 * Reconciles an extras selection with the cleaning type it will be priced
 * for. The Move Basic/Complete package choice only exists for Move-In/
 * Move-Out; if the customer switches to another cleaning type, the package
 * choice is dropped so an invalid combination can't persist into the quote.
 * Every other extra (classic add-ons, Game/Media Room, sofa/windows,
 * outdoor) is valid for every cleaning type and is kept. Pure.
 */
export function reconcileExtrasForCleaningType(selection: AddOnSelection, cleaningType: CleaningType): AddOnSelection {
  if (cleaningType === "move") return selection;
  if (selection.movePackageLevel === undefined) return selection;
  const { movePackageLevel: _dropped, ...rest } = selection;
  void _dropped;
  return rest;
}

export function hasAnyExtras(selection: AddOnSelection | null | undefined): boolean {
  if (!selection) return false;
  return (
    selection.addOnIds.length > 0 ||
    (selection.specialRooms?.length ?? 0) > 0 ||
    (selection.quantifiedAddOns?.length ?? 0) > 0 ||
    Object.values(selection.outdoorSelection ?? {}).some((value) => value !== undefined) ||
    selection.movePackageLevel === "complete"
  );
}

/** The extras a saved quote was originally priced with, read from its immutable pricing_snapshot.input. */
export function extrasSelectionFromSnapshotInput(snapshot: PricingSnapshotLike | null | undefined): AddOnSelection {
  const input = snapshot?.input;
  if (!input) return EMPTY_ADD_ON_SELECTION;
  const selection: AddOnSelection = { addOnIds: [...(input.addOnIds ?? [])] };
  if (input.specialRooms && input.specialRooms.length > 0) selection.specialRooms = [...input.specialRooms];
  if (input.cleaningType === "move" && input.movePackageLevel) selection.movePackageLevel = input.movePackageLevel;
  if (input.outdoorSelection && Object.keys(input.outdoorSelection).length > 0) {
    selection.outdoorSelection = { ...input.outdoorSelection };
  }
  if (input.quantifiedAddOns && input.quantifiedAddOns.length > 0) {
    selection.quantifiedAddOns = input.quantifiedAddOns.map((entry) => ({ ...entry }));
  }
  return selection;
}

/** True when the booking URL carries an explicit post-estimate customization (any extras param, including the "revised to none" marker). */
export function hasExplicitCustomizationParams(params: Record<string, string | string[] | undefined>): boolean {
  return ["extras", "addOns", "specialRooms", "movePackageLevel", "outdoor", "windows"].some(
    (key) => params[key] !== undefined
  );
}
