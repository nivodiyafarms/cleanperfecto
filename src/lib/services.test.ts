import { describe, expect, it } from "vitest";
import { SERVICES, type ServiceId } from "./services";

const EXPECTED_ADD_ONS_NOTES: Record<ServiceId, string> = {
  standard:
    "Oven, fridge and cabinet interior cleaning are available as optional extras.",
  deep: "Includes up to 5 reachable interior window panes. Oven, fridge and cabinet interior cleaning are optional extras.",
  move: "Choose Basic, or upgrade to Complete for fridge, oven and cabinet interior cleaning.",
  recurring:
    "Choose extras to suit your routine. Your agreed cleaning scope confirms what's included.",
};

describe("SERVICES addOnsNote", () => {
  it("includes the approved add-ons note for every service", () => {
    for (const service of SERVICES) {
      expect(service.addOnsNote).toBe(EXPECTED_ADD_ONS_NOTES[service.id]);
    }
    expect(SERVICES.map((service) => service.id).sort()).toEqual(
      (Object.keys(EXPECTED_ADD_ONS_NOTES) as ServiceId[]).sort(),
    );
  });
});
