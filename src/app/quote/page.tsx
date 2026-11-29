import type { Metadata } from "next";
import QuoteWizard from "@/components/quote-wizard/QuoteWizard";

// QA-accessible directly, but NOT yet linked from the homepage CTA or
// production navigation (a separate, later milestone connects "Get My
// Cleaning Quote" -> /quote after manual review). No noindex — this is
// intended to become the production quote route shortly and the project
// has no existing convention of temporarily noindexing pre-launch routes.
export const metadata: Metadata = {
  title: "Get Your Cleaning Estimate — CleanPerfecto",
  description:
    "Tell us about your cleaning and get a personalized estimate from CleanPerfecto in under a minute.",
};

export default async function QuotePage({ searchParams }: { searchParams: Promise<{ ref?: string | string[] }> }) {
  const params = await searchParams;
  const ref = typeof params.ref === "string" ? params.ref : "";
  // Server clock only — never a query-parameter override. Hydrates the
  // offer badge; the client advances after mount.
  const nowIso = new Date().toISOString();
  return <QuoteWizard nowIso={nowIso} initialReferralCode={ref} />;
}
