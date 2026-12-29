import { ADD_ON_CATALOG } from "@/lib/pricing/add-ons";
import type {
  AddOnId,
  CalculationInput,
  CalculationResult,
  MovePackageLevel,
} from "@/lib/pricing/types";

/**
 * One display line for a selected optional extra. Built ONLY from the
 * server-saved pricing snapshot ({ input, result }) — never re-priced and
 * never read from client input. `amount` is null when the extra needs a
 * custom/manual quote (no price was calculated for it).
 */
export interface ExtraLine {
  kind: "add_on" | "special_room" | "quantified" | "outdoor" | "move_package" | "included";
  label: string;
  /** Quantity text such as "3 seats" / "12 panes" when the extra is quantity-based. */
  quantityLabel: string | null;
  amount: number | null;
  /** "starting_at" amounts are approved minimums, not guaranteed prices. */
  startingAt: boolean;
  /** True when the extra requires a custom quote (not included in the total). */
  customQuote: boolean;
}

export interface PricingSnapshotLike {
  input?: Partial<CalculationInput> | null;
  result?: Partial<CalculationResult> | null;
}

function money(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

function quantifiedUnit(id: string, quantity: number): string {
  if (id === "sofa_cleaning") return quantity === 1 ? "seat" : "seats";
  return quantity === 1 ? "pane" : "panes";
}

function addOnLabel(id: AddOnId): string {
  return ADD_ON_CATALOG[id]?.label ?? id;
}

/**
 * Every selected optional extra in a saved snapshot, itemized: classic
 * add-ons (with their saved price), Game Room / Media Room, quantity-based
 * sofa/windows, outdoor extras (including custom-quote outdoor items), and a
 * Complete Move package when chosen. Tolerant of historical snapshots that
 * predate any of these fields (missing arrays read as empty).
 */
export function extrasLinesFromSnapshot(snapshot: PricingSnapshotLike | null | undefined): ExtraLine[] {
  if (!snapshot) return [];
  const input = snapshot.input ?? {};
  const result = snapshot.result ?? {};
  const lines: ExtraLine[] = [];
  const isPackage = result.discountProgram === "prepaid_package";

  if (input.cleaningType === "move" && (input.movePackageLevel ?? result.movePackageLevel) === "complete") {
    lines.push({
      kind: "move_package",
      label: "Complete Move-In/Move-Out package",
      quantityLabel: null,
      amount: typeof result.moveCompleteUpgrade === "number" ? result.moveCompleteUpgrade : null,
      startingAt: false,
      customQuote: result.moveCompleteUpgradeConfigured === false,
    });
  }

  const priced = isPackage ? result.packagePricedAddOns ?? [] : result.pricedAddOns ?? [];
  const pricedIds = new Set<string>();
  for (const entry of priced) {
    pricedIds.add(entry.id);
    lines.push({
      kind: "add_on",
      label: entry.visitNumber ? `${entry.label} (visit ${entry.visitNumber})` : entry.label,
      quantityLabel: null,
      amount: typeof entry.amount === "number" ? entry.amount : null,
      startingAt: entry.pricingKind === "starting_at",
      customQuote: false,
    });
  }
  const manual = isPackage ? result.packageManualQuoteAddOns ?? [] : result.manualQuoteAddOns ?? [];
  for (const entry of manual) {
    pricedIds.add(entry.id);
    lines.push({
      kind: "add_on",
      label: entry.visitNumber ? `${entry.label} (visit ${entry.visitNumber})` : entry.label,
      quantityLabel: null,
      amount: null,
      startingAt: false,
      customQuote: true,
    });
  }
  // Fallback for very old snapshots that stored the ids on the input but no
  // priced breakdown on the result.
  if (!isPackage && priced.length === 0 && manual.length === 0) {
    for (const id of input.addOnIds ?? []) {
      lines.push({ kind: "add_on", label: addOnLabel(id), quantityLabel: null, amount: null, startingAt: false, customQuote: false });
    }
  }
  for (const entry of result.includedByCompletePackage ?? []) {
    lines.push({ kind: "included", label: `${entry.label} (included in Complete package)`, quantityLabel: null, amount: 0, startingAt: false, customQuote: false });
  }

  const specialRooms = result.specialRoomCharges ?? [];
  if (specialRooms.length > 0) {
    for (const entry of specialRooms) {
      lines.push({ kind: "special_room", label: entry.label, quantityLabel: null, amount: typeof entry.amount === "number" ? entry.amount : null, startingAt: false, customQuote: false });
    }
  } else {
    for (const id of input.specialRooms ?? []) {
      lines.push({ kind: "special_room", label: id === "game_room" ? "Game Room" : "Media / Theater Room", quantityLabel: null, amount: null, startingAt: false, customQuote: false });
    }
  }

  for (const entry of result.quantifiedAddOns ?? []) {
    lines.push({
      kind: "quantified",
      label: entry.label,
      quantityLabel: `${entry.quantity} ${quantifiedUnit(entry.id, entry.quantity)}`,
      amount: typeof entry.amount === "number" ? entry.amount : null,
      startingAt: false,
      customQuote: false,
    });
  }

  for (const entry of result.outdoorCharges ?? []) {
    lines.push({ kind: "outdoor", label: entry.label, quantityLabel: null, amount: typeof entry.amount === "number" ? entry.amount : null, startingAt: false, customQuote: false });
  }
  for (const entry of result.outdoorManualCharges ?? []) {
    lines.push({ kind: "outdoor", label: entry.label, quantityLabel: null, amount: null, startingAt: false, customQuote: true });
  }

  return lines;
}

/**
 * True when this extra's price is already inside calculatedTotal / range.upper
 * (e.g. Complete Move package upgrade). Must not be listed as a separate
 * optional charge with a dollar amount next to the customer-facing total.
 */
export function isIncludedInPriceExtra(line: ExtraLine): boolean {
  if (line.kind === "included") return true;
  // Complete Move package upgrade is added into calculatedTotal before the
  // customer-facing range is built — never show it as an optional $ add-on.
  if (line.kind === "move_package" && !line.customQuote) return true;
  return false;
}

/** Split extras into included-in-price vs separately optional. */
export function partitionExtraLines(lines: ExtraLine[]): {
  includedInPrice: ExtraLine[];
  optional: ExtraLine[];
} {
  const includedInPrice: ExtraLine[] = [];
  const optional: ExtraLine[] = [];
  for (const line of lines) {
    if (isIncludedInPriceExtra(line)) includedInPrice.push(line);
    else optional.push(line);
  }
  return { includedInPrice, optional };
}

/** Label only — no dollar amount (price already in the customer total). */
export function formatIncludedInPriceLine(line: ExtraLine): string {
  return line.label;
}

export function formatIncludedInPriceLines(lines: ExtraLine[]): string[] {
  return lines.map(formatIncludedInPriceLine);
}

/** "Inside Oven — $30.00", "Sofa Cleaning — 3 seats — $57.00", "Large Patio — custom quote". */
export function formatExtraLine(line: ExtraLine): string {
  // Included-in-price lines never carry a separate dollar amount.
  if (isIncludedInPriceExtra(line)) return formatIncludedInPriceLine(line);
  const parts = [line.label];
  if (line.quantityLabel) parts.push(line.quantityLabel);
  if (line.customQuote) parts.push("custom quote");
  else if (line.amount !== null) parts.push(`${line.startingAt ? "from " : ""}${money(line.amount)}`);
  return parts.join(" — ");
}

export function formatExtraLines(lines: ExtraLine[]): string[] {
  return lines.length > 0 ? lines.map(formatExtraLine) : ["None"];
}

export function movePackageLevelOf(snapshot: PricingSnapshotLike | null | undefined): MovePackageLevel | null {
  const input = snapshot?.input;
  if (!input || input.cleaningType !== "move") return null;
  return input.movePackageLevel ?? "basic";
}
