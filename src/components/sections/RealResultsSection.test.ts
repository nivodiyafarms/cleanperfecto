import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import RealResultsSection from "./RealResultsSection";
import { FACEBOOK_URL, TIKTOK_URL } from "@/lib/landing/real-results";

describe("RealResultsSection", () => {
  it("replaces the quote button with the TikTok and Facebook social links sentence", () => {
    const html = renderToStaticMarkup(createElement(RealResultsSection));

    // "Get my quote" button is removed
    expect(html).not.toContain("Get my quote");
    expect(html).not.toContain('href="/quote"');

    // Old social link text is removed
    expect(html).not.toContain("See more on TikTok");
    expect(html).not.toContain("See more on Facebook");

    // Sentence is present in full
    const plainText = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(plainText).toContain("Check more videos on TikTok and Facebook");

    // Extract all anchor tags
    const anchors = [...html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)].map((m) => m[0]);
    expect(anchors).toHaveLength(2);

    const [tiktokLink, facebookLink] = anchors;

    // TikTok link checks
    expect(tiktokLink).toContain(`href="${TIKTOK_URL}"`);
    expect(tiktokLink).toContain('target="_blank"');
    expect(tiktokLink).toContain('rel="noopener noreferrer"');
    expect(tiktokLink).toContain("<span>TikTok</span>");
    expect(tiktokLink).toContain('aria-hidden="true"');
    expect(tiktokLink).toContain("min-h-[44px]");
    expect(tiktokLink).toContain("inline-flex");
    expect(tiktokLink).toContain("h-6 w-6");

    // Facebook link checks
    expect(facebookLink).toContain(`href="${FACEBOOK_URL}"`);
    expect(facebookLink).toContain('target="_blank"');
    expect(facebookLink).toContain('rel="noopener noreferrer"');
    expect(facebookLink).toContain("<span>Facebook</span>");
    expect(facebookLink).toContain('aria-hidden="true"');
    expect(facebookLink).toContain("min-h-[44px]");
    expect(facebookLink).toContain("inline-flex");
    expect(facebookLink).toContain("h-6 w-6");

    // 18px text container
    expect(html).toContain("text-lg");
  });
});
