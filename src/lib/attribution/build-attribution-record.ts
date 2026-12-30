import { classifyMarketingChannel } from "./classify-channel";
import { ATTRIBUTION_SCHEMA_VERSION, type AttributionRecord, type FirstTouchSignals } from "./types";

/** Classifies signals into the persisted JSONB record. */
export function buildAttributionRecord(signals: FirstTouchSignals): AttributionRecord {
  return {
    version: ATTRIBUTION_SCHEMA_VERSION,
    channel: classifyMarketingChannel(signals),
    utmSource: signals.utmSource,
    utmMedium: signals.utmMedium,
    utmCampaign: signals.utmCampaign,
    utmTerm: signals.utmTerm,
    utmContent: signals.utmContent,
    gclid: signals.gclid,
    referringDomain: signals.referringDomain,
    landingPath: signals.landingPath,
    firstVisitAt: signals.firstVisitAt,
  };
}
