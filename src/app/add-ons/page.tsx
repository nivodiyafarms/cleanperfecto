import type { Metadata } from "next";
import Link from "next/link";
import SiteFooter from "@/components/footer/SiteFooter";
import SiteNav from "@/components/nav/SiteNav";
import {
  ADD_ON_CATALOG,
  EXTERIOR_WINDOW_CUSTOMER_NOTE,
  QUANTIFIED_ADD_ON_CATALOG,
  SOFA_CLEANING_DETAIL_COPY,
  SOFA_CLEANING_PUBLIC_SHORT_LINE,
} from "@/lib/pricing/add-ons";
import {
  ALGAE_MILDEW_CONFIG,
  ALGAE_MILDEW_CUSTOMER_NOTE,
  GARAGE_CONFIG,
  OIL_DEGREASE_PER_BAY,
  OUTDOOR_STANDARD_SCOPE_NOTE,
  PATIO_CONFIG,
  PORCH_CONFIG,
  TRIO_CONFIG,
  type SizeBand,
} from "@/lib/pricing/outdoor-add-ons";

export const metadata: Metadata = {
  title: "Add-ons — CleanPerfecto",
  description:
    "Optional indoor, outdoor, window, and sofa cleaning add-ons for your CleanPerfecto quote.",
};

const INDOOR_PRICED_IDS = [
  "inside_refrigerator",
  "inside_oven",
  "refrigerator_oven_bundle",
  "inside_cabinets_drawers",
  "extra_pet_hair_removal",
] as const;

const INDOOR_MANUAL_IDS = [
  "carpet_shampooing",
  "heavy_organization",
  "additional_interior_window_detailing",
  "boxing_packing",
] as const;

function formatSizeBands(config: SizeBand<string>[]) {
  return config.map((band, index) => {
    const lower = index === 0 ? null : config[index - 1]!.maxSqFt + 1;
    const rangeLabel = lower === null ? `Up to ${band.maxSqFt} sq ft` : `${lower}–${band.maxSqFt} sq ft`;
    return { rangeLabel, amount: band.amount };
  });
}

const PORCH_BANDS = formatSizeBands(PORCH_CONFIG);
const PATIO_BANDS = formatSizeBands(PATIO_CONFIG);
const PORCH_MAX_SQFT = PORCH_CONFIG[PORCH_CONFIG.length - 1]!.maxSqFt;
const PATIO_MAX_SQFT = PATIO_CONFIG[PATIO_CONFIG.length - 1]!.maxSqFt;
const GARAGE_MAX_CARS = GARAGE_CONFIG[GARAGE_CONFIG.length - 1]!.cars;

const TRIO_BUNDLES = (["small", "medium", "large"] as const).map((size) => {
  const t = TRIO_CONFIG[size];
  return {
    label: `${size[0]!.toUpperCase()}${size.slice(1)} Trio`,
    amount: t.amount,
    detail: `${t.garageCars}-car garage, porch up to ${t.porchMaxSqFt} sq ft, patio up to ${t.patioMaxSqFt} sq ft`,
  };
});

const ALGAE_MILDEW_TIERS = (["small", "medium", "large"] as const).map((size) => ({
  label: `${size[0]!.toUpperCase()}${size.slice(1)}`,
  amount: ALGAE_MILDEW_CONFIG[size],
}));

function priceLabelForIndoor(id: (typeof INDOOR_PRICED_IDS)[number]): string {
  const def = ADD_ON_CATALOG[id];
  if (def.kind === "starting_at") return `Starting at $${def.amount}`;
  return `$${def.amount}`;
}

export default function AddOnsPage() {
  const interiorWindow = QUANTIFIED_ADD_ON_CATALOG.interior_window_detailing;
  const exteriorWindow = QUANTIFIED_ADD_ON_CATALOG.exterior_window_cleaning;

  return (
    <>
      <SiteNav />
      <main className="mx-auto max-w-3xl flex-1 px-6 pb-16 pt-28 lg:px-8">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">Add-ons</h1>
        <p className="mt-4 text-base leading-relaxed text-muted">
          Optional extras you can add when you request a quote. Final scope and rate are confirmed before
          service. Add-ons are not reduced by first-cleaning or recurring cleaning discounts.
        </p>

        <section className="mt-12" aria-labelledby="indoor-addons-heading">
          <h2 id="indoor-addons-heading" className="text-xl font-semibold text-foreground">
            Indoor add-ons
          </h2>
          <ul className="mt-4 space-y-3 text-base text-foreground">
            {INDOOR_PRICED_IDS.map((id) => (
              <li key={id} className="flex items-baseline justify-between gap-4 border-b border-border pb-3">
                <span>{ADD_ON_CATALOG[id].label}</span>
                <span className="shrink-0 font-medium whitespace-nowrap">{priceLabelForIndoor(id)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm font-medium text-foreground">Available by quote</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
            {INDOOR_MANUAL_IDS.map((id) => (
              <li key={id}>{ADD_ON_CATALOG[id].label}</li>
            ))}
          </ul>
        </section>

        <section className="mt-12" aria-labelledby="window-addons-heading">
          <h2 id="window-addons-heading" className="text-xl font-semibold text-foreground">
            Window add-ons
          </h2>
          <ul className="mt-4 space-y-3 text-base text-foreground">
            <li className="flex items-baseline justify-between gap-4 border-b border-border pb-3">
              <span>{interiorWindow.label}</span>
              <span className="shrink-0 font-medium whitespace-nowrap">${interiorWindow.perUnitAmount} each</span>
            </li>
            <li className="border-b border-border pb-3">
              <div className="flex items-baseline justify-between gap-4">
                <span>{exteriorWindow.label}</span>
                <span className="shrink-0 font-medium whitespace-nowrap">${exteriorWindow.perUnitAmount} each</span>
              </div>
              <p className="mt-1 text-sm text-muted">{EXTERIOR_WINDOW_CUSTOMER_NOTE}</p>
            </li>
          </ul>
        </section>

        <section className="mt-12" aria-labelledby="sofa-addons-heading">
          <h2 id="sofa-addons-heading" className="text-xl font-semibold text-foreground">
            Sofa / couch cleaning
          </h2>
          <p className="mt-2 text-sm font-medium text-foreground">{SOFA_CLEANING_PUBLIC_SHORT_LINE}</p>
          <p className="mt-3 text-base text-foreground">{SOFA_CLEANING_DETAIL_COPY}</p>
          <p className="mt-3 text-sm text-muted">
            Priced for 3 or more seats. 1-seat and 2-seat pieces are not offered at a fixed price — contact us
            and we&apos;ll quote those on request. Method, fabric, and sectional seat-counting details are
            confirmed on request.
          </p>
        </section>

        <section className="mt-12" aria-labelledby="outdoor-addons-heading">
          <h2 id="outdoor-addons-heading" className="text-xl font-semibold text-foreground">
            Outdoor cleaning
          </h2>
          <p className="mt-3 text-sm text-muted">{OUTDOOR_STANDARD_SCOPE_NOTE}</p>

          <h3 className="mt-6 text-base font-semibold text-foreground">Porch</h3>
          <ul className="mt-2 space-y-1 text-sm text-muted">
            {PORCH_BANDS.map((band) => (
              <li key={band.rangeLabel} className="flex items-baseline justify-between gap-3">
                <span>{band.rangeLabel}</span>
                <span className="whitespace-nowrap text-foreground">${band.amount}</span>
              </li>
            ))}
            <li className="flex items-baseline justify-between gap-3">
              <span>Over {PORCH_MAX_SQFT} sq ft</span>
              <span className="whitespace-nowrap text-foreground">Custom Quote</span>
            </li>
          </ul>

          <h3 className="mt-6 text-base font-semibold text-foreground">Patio</h3>
          <ul className="mt-2 space-y-1 text-sm text-muted">
            {PATIO_BANDS.map((band) => (
              <li key={band.rangeLabel} className="flex items-baseline justify-between gap-3">
                <span>{band.rangeLabel}</span>
                <span className="whitespace-nowrap text-foreground">${band.amount}</span>
              </li>
            ))}
            <li className="flex items-baseline justify-between gap-3">
              <span>Over {PATIO_MAX_SQFT} sq ft</span>
              <span className="whitespace-nowrap text-foreground">Custom Quote</span>
            </li>
          </ul>

          <h3 className="mt-6 text-base font-semibold text-foreground">Garage</h3>
          <ul className="mt-2 space-y-1 text-sm text-muted">
            {GARAGE_CONFIG.map((garage) => (
              <li key={garage.cars} className="flex items-baseline justify-between gap-3">
                <span>{garage.cars}-Car</span>
                <span className="whitespace-nowrap text-foreground">${garage.amount}</span>
              </li>
            ))}
            <li className="flex items-baseline justify-between gap-3">
              <span>Over {GARAGE_MAX_CARS}-Car</span>
              <span className="whitespace-nowrap text-foreground">Custom Quote</span>
            </li>
          </ul>

          <h3 className="mt-6 text-base font-semibold text-foreground">Trio bundles</h3>
          <p className="mt-1 text-sm text-muted">
            Garage + Porch + Patio. Optional selection — never applied automatically.
          </p>
          <ul className="mt-2 space-y-2 text-sm text-muted">
            {TRIO_BUNDLES.map((trio) => (
              <li key={trio.label}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-foreground">{trio.label}</span>
                  <span className="font-medium whitespace-nowrap text-foreground">${trio.amount}</span>
                </div>
                <p className="mt-0.5 text-xs">{trio.detail}</p>
              </li>
            ))}
          </ul>

          <h3 className="mt-6 text-base font-semibold text-foreground">Heavy Garage Oil &amp; Degrease</h3>
          <p className="mt-1 text-sm text-muted">
            ${OIL_DEGREASE_PER_BAY} per bay. Additional to regular garage cleaning.
          </p>

          <h3 className="mt-6 text-base font-semibold text-foreground">Black Algae &amp; Mildew Deep Treatment</h3>
          <ul className="mt-2 space-y-1 text-sm text-muted">
            {ALGAE_MILDEW_TIERS.map((tier) => (
              <li key={tier.label} className="flex items-baseline justify-between gap-3">
                <span>{tier.label}</span>
                <span className="whitespace-nowrap text-foreground">${tier.amount}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-muted">{ALGAE_MILDEW_CUSTOMER_NOTE}</p>
        </section>

        <div className="mt-12 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/quote"
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-8 py-3 text-base font-medium text-foreground transition-colors hover:bg-secondary"
          >
            Get My Cleaning Quote
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-border px-8 py-3 text-base font-medium text-foreground transition-colors hover:border-secondary"
          >
            Back to homepage
          </Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
