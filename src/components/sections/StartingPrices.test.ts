import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import StartingPrices from "./StartingPrices";
import { ADD_ON_CATALOG } from "@/lib/pricing/add-ons";
import { SPECIAL_ROOM_CONFIG, SPECIAL_ROOM_LABELS } from "@/lib/pricing/room-adjustments";
import { GARAGE_CONFIG, PORCH_CONFIG, TRIO_CONFIG } from "@/lib/pricing/outdoor-add-ons";

describe("StartingPrices", () => {
  it("omits the repeated quote button while preserving estimates disclaimer, add-ons links, and price cards", () => {
    const html = renderToStaticMarkup(createElement(StartingPrices));

    // Repeated quote button is removed
    expect(html).not.toContain("Get My Cleaning Quote");
    expect(html).not.toContain('href="/quote"');

    // Estimates disclaimer paragraph remains
    expect(html).toContain("Starting prices are estimates.");

    // Both Add-ons links remain
    const addOnsLinks = [...html.matchAll(/<a\b[^>]*href="\/add-ons"[^>]*>[\s\S]*?<\/a>/g)];
    expect(addOnsLinks).toHaveLength(2);

    // Property tier cards & Move-In / Move-Out remain
    expect(html).toContain("Studio / 1 Bath Apartment");
    expect(html).toContain("From $109");
    expect(html).toContain("Move-In / Move-Out Cleaning");
    expect(html).toContain("From $199");

    // Data-backed add-on, dedicated room, and outdoor price cards remain
    const fridge = ADD_ON_CATALOG.inside_refrigerator;
    expect(html).toContain(fridge.label);
    expect(html).toContain(`$${fridge.amount}`);

    expect(html).toContain(SPECIAL_ROOM_LABELS.game_room);
    expect(html).toContain(`$${SPECIAL_ROOM_CONFIG.standard.game_room}`);

    expect(html).toContain(`$${PORCH_CONFIG[0]!.amount}`);
    expect(html).toContain(`$${GARAGE_CONFIG[0]!.amount}`);
    expect(html).toContain(`$${TRIO_CONFIG.small.amount}`);

    // Custom Quote labels remain for oversized outdoor tiers
    const customQuoteMatches = [...html.matchAll(/Custom Quote/g)];
    expect(customQuoteMatches.length).toBeGreaterThanOrEqual(3);
  });
});
