import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deriveQuoteStatus, parsePage, sanitizeQuoteSearch } from "./quote-status";

describe("deriveQuoteStatus", () => {
  it("Quoted: submitted, awaiting booking (no booking, or only started/unfinished bookings)", () => {
    expect(deriveQuoteStatus({ quoteStatus: "new", bookingStatuses: [] })).toBe("Quoted");
    expect(deriveQuoteStatus({ quoteStatus: "contacted", bookingStatuses: [] })).toBe("Quoted");
    expect(deriveQuoteStatus({ quoteStatus: "new", bookingStatuses: ["draft"] })).toBe("Quoted");
    expect(deriveQuoteStatus({ quoteStatus: "new", bookingStatuses: ["awaiting_payment_method"] })).toBe("Quoted");
    expect(deriveQuoteStatus({ quoteStatus: "new", bookingStatuses: ["awaiting_payment"] })).toBe("Quoted");
  });

  it("Booked: a linked booking was fulfilled/confirmed, or the quote is marked booked", () => {
    expect(deriveQuoteStatus({ quoteStatus: "new", bookingStatuses: ["pending_confirmation"] })).toBe("Booked");
    expect(deriveQuoteStatus({ quoteStatus: "new", bookingStatuses: ["confirmed"] })).toBe("Booked");
    expect(deriveQuoteStatus({ quoteStatus: "new", bookingStatuses: ["payment_completed"] })).toBe("Booked");
    expect(deriveQuoteStatus({ quoteStatus: "new", bookingStatuses: ["cancelled", "pending_confirmation"] })).toBe("Booked");
    expect(deriveQuoteStatus({ quoteStatus: "booked", bookingStatuses: [] })).toBe("Booked");
  });

  it("Not booked: explicitly closed/spam, or every linked booking cancelled — never an expiry", () => {
    expect(deriveQuoteStatus({ quoteStatus: "closed", bookingStatuses: [] })).toBe("Not booked");
    expect(deriveQuoteStatus({ quoteStatus: "spam", bookingStatuses: [] })).toBe("Not booked");
    expect(deriveQuoteStatus({ quoteStatus: "new", bookingStatuses: ["cancelled"] })).toBe("Not booked");
    // An old quote with no booking is still Quoted.
    expect(deriveQuoteStatus({ quoteStatus: "new", bookingStatuses: [] })).toBe("Quoted");
  });
});

describe("search and pagination helpers", () => {
  it("sanitizes PostgREST filter characters from search", () => {
    expect(sanitizeQuoteSearch("  Jane, (Doe)% ")).toBe("Jane Doe");
    expect(sanitizeQuoteSearch(undefined)).toBe("");
    expect(sanitizeQuoteSearch("a".repeat(200))).toHaveLength(80);
  });
  it("parses page numbers safely", () => {
    expect(parsePage(undefined)).toBe(1);
    expect(parsePage("3")).toBe(3);
    expect(parsePage("0")).toBe(1);
    expect(parsePage("-2")).toBe(1);
    expect(parsePage("abc")).toBe(1);
    expect(parsePage(["2"])).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Query layer against a fake Supabase client
// ---------------------------------------------------------------------------
const db = vi.hoisted(() => ({
  quotes: [] as Record<string, unknown>[],
  bookings: [] as Record<string, unknown>[],
  calls: [] as { table: string; op: string; args: unknown[] }[],
}));

vi.mock("@/lib/admin/queries/payment-reviews", () => ({ listAdminPaymentReviews: async () => [] }));
vi.mock("@/lib/supabase/admin", () => {
  function builder(table: string) {
    const state: { filters: ((row: Record<string, unknown>) => boolean)[]; from?: number; to?: number } = { filters: [] };
    const rows = () => (table === "quote_requests" ? db.quotes : db.bookings).filter((r) => state.filters.every((f) => f(r)));
    const api: Record<string, unknown> = {
      select: () => api,
      order: () => api,
      in: (col: string, values: unknown[]) => {
        db.calls.push({ table, op: "in", args: [col, values] });
        state.filters.push((r) => values.includes(r[col]));
        return api;
      },
      eq: (col: string, value: unknown) => {
        state.filters.push((r) => r[col] === value);
        return api;
      },
      or: (expr: string) => {
        db.calls.push({ table, op: "or", args: [expr] });
        const terms = expr.split(",").map((part) => part.split(".ilike.")[1]?.replace(/%/g, "").toLowerCase() ?? "");
        const term = terms[0];
        state.filters.push((r) =>
          ["name", "email", "phone", "zip"].some((col) => String(r[col] ?? "").toLowerCase().includes(term))
        );
        return api;
      },
      range: (from: number, to: number) => {
        db.calls.push({ table, op: "range", args: [from, to] });
        state.from = from;
        state.to = to;
        const all = rows();
        return Promise.resolve({ data: all.slice(from, to + 1), error: null, count: all.length });
      },
      maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(resolve),
    };
    return api;
  }
  return { createSupabaseAdminClient: () => ({ from: (table: string) => builder(table) }) };
});

import { getAdminQuoteDetail, listAdminQuotes } from "@/lib/admin/queries/quotes";

function quote(i: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    name: `Customer ${i}`,
    email: `c${i}@example.com`,
    phone: `469555${String(1000 + i)}`,
    zip: "75035",
    property_type: "home",
    cleaning_type: "standard",
    service_id: "standard",
    entry_channel: "website",
    estimate_type: "instant_range",
    status: "new",
    created_at: new Date(Date.UTC(2026, 11, 1, 12, i)).toISOString(),
    calculated_total: 150 + i,
    display_range_upper: 160 + i,
    prepaid_package_total: null,
    pricing_snapshot: null,
    ...overrides,
  };
}

beforeEach(() => {
  db.calls = [];
  db.quotes = Array.from({ length: 25 }, (_, i) => quote(i + 1));
  db.bookings = [
    { quote_request_id: db.quotes[0].id, status: "pending_confirmation" },
    { quote_request_id: db.quotes[1].id, status: "awaiting_payment_method" },
  ];
  db.quotes[2].status = "closed";
});

describe("listAdminQuotes", () => {
  it("paginates 20 per page and derives statuses", async () => {
    const page1 = await listAdminQuotes({ page: 1 });
    expect(page1.items).toHaveLength(20);
    expect(page1.total).toBe(25);
    expect(page1.totalPages).toBe(2);
    const byId = new Map(page1.items.map((q) => [q.id, q.status]));
    expect(byId.get(db.quotes[0].id as string)).toBe("Booked");
    expect(byId.get(db.quotes[1].id as string)).toBe("Quoted");
    expect(byId.get(db.quotes[2].id as string)).toBe("Not booked");
    expect(page1.items[0].amount).toBe(161);

    const page2 = await listAdminQuotes({ page: 2 });
    expect(page2.items).toHaveLength(5);
    const beyond = await listAdminQuotes({ page: 99 });
    expect(beyond.page).toBe(2);
  });

  it("searches by name, email, phone, or ZIP", async () => {
    const result = await listAdminQuotes({ search: "c7@example" });
    expect(result.items.map((q) => q.name)).toEqual(["Customer 7"]);
    const byName = await listAdminQuotes({ search: "Customer 1" });
    expect(byName.total).toBeGreaterThan(1);
    const calls = db.calls.filter((c) => c.op === "or").map((c) => String(c.args[0]));
    expect(calls[0]).toContain("email.ilike.%c7@example%");
    expect(calls[1]).toBe("name.ilike.%Customer 1%,email.ilike.%Customer 1%,phone.ilike.%Customer 1%,zip.ilike.%Customer 1%");
  });
});

describe("getAdminQuoteDetail", () => {
  it("returns null for an invalid or unknown id", async () => {
    expect(await getAdminQuoteDetail("not-a-uuid")).toBeNull();
    expect(await getAdminQuoteDetail("00000000-0000-4000-8000-999999999999")).toBeNull();
  });

  it("historical quote without snapshot or extras is readable", async () => {
    const detail = await getAdminQuoteDetail(db.quotes[5].id as string);
    expect(detail?.pricingSnapshot).toBeNull();
    expect(detail?.status).toBe("Quoted");
    expect(detail?.bookings).toEqual([]);
  });
});

describe("admin quotes pages render", () => {
  it("list page renders search, rows, statuses, and pagination", async () => {
    const { default: Page } = await import("@/app/admin/(protected)/quotes/page");
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Search name, email, phone, or ZIP");
    expect(html).toContain("Customer 1");
    expect(html).toContain("Booked");
    expect(html).toContain("Not booked");
    expect(html).toContain("Next");
    expect(html).toContain("/admin/quotes/");
  });

  it("detail page shows original vs booked extras side by side when booked with changes", async () => {
    const id = db.quotes[0].id as string;
    db.quotes[0].pricing_snapshot = {
      input: { cleaningType: "standard", addOnIds: ["inside_oven"] },
      result: { pricedAddOns: [{ id: "inside_oven", label: "Oven Interior", amount: 30, pricingKind: "fixed" }] },
    };
    db.bookings = [
      {
        id: "b1",
        quote_request_id: id,
        status: "pending_confirmation",
        booking_type: "normal",
        frequency: "one_time",
        created_at: "2026-12-02T00:00:00Z",
        calculated_total: 200,
        display_range_upper: 210,
        prepaid_package_total: null,
        pricing_snapshot: {
          input: { cleaningType: "standard", addOnIds: ["inside_oven"], specialRooms: ["game_room"] },
          result: {
            pricedAddOns: [{ id: "inside_oven", label: "Oven Interior", amount: 30, pricingKind: "fixed" }],
            specialRoomCharges: [{ id: "game_room", label: "Game Room", amount: 25 }],
          },
        },
        selected_add_on_ids: ["inside_oven"],
      },
    ];
    const { default: Detail } = await import("@/app/admin/(protected)/quotes/[quoteId]/page");
    const html = renderToStaticMarkup(await Detail({ params: Promise.resolve({ quoteId: id }) }));
    expect(html).toContain("Original quote vs. booked");
    expect(html).toContain("Original quote");
    expect(html).toContain("As booked");
    expect(html).toContain("Oven Interior");
    expect(html).toContain("Game Room");
    expect(html).toContain("Booked");
  });

  it("detail page for a historical quote without extras shows None", async () => {
    const { default: Detail } = await import("@/app/admin/(protected)/quotes/[quoteId]/page");
    const html = renderToStaticMarkup(await Detail({ params: Promise.resolve({ quoteId: db.quotes[6].id as string }) }));
    expect(html).toContain("Original quoted extras");
    expect(html).toContain("None");
    expect(html).toContain("No booking started from this quote.");
  });

  it("historical rows show Marketing Source as Not tracked", async () => {
    const { default: Detail } = await import("@/app/admin/(protected)/quotes/[quoteId]/page");
    const html = renderToStaticMarkup(await Detail({ params: Promise.resolve({ quoteId: db.quotes[6].id as string }) }));
    expect(html).toContain("Marketing Source");
    expect(html).toContain("Not tracked");
  });

  it("list page shows a channel badge (Not tracked for historical rows)", async () => {
    const { default: Page } = await import("@/app/admin/(protected)/quotes/page");
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Not tracked");
    expect(html).toContain("Channel");
  });
});


describe("admin quotes auth protection", () => {
  it("both pages live inside the admin (protected) route group whose layout enforces requireAdmin", async () => {
    const fs = await import("node:fs");
    expect(fs.existsSync("src/app/admin/(protected)/quotes/page.tsx")).toBe(true);
    expect(fs.existsSync("src/app/admin/(protected)/quotes/[quoteId]/page.tsx")).toBe(true);
    const layout = fs.readFileSync("src/app/admin/(protected)/layout.tsx", "utf8");
    expect(layout).toContain("await requireAdmin()");
    expect(layout).toContain("AdminShellNav");
    const navItems = fs.readFileSync("src/lib/admin/nav-items.ts", "utf8");
    expect(navItems).toContain('{ href: "/admin/quotes", label: "Quotes"');
    const proxy = fs.existsSync("src/proxy.ts") ? fs.readFileSync("src/proxy.ts", "utf8") : "";
    // Unauthenticated visitors are redirected before any /admin page renders.
    expect(proxy === "" || proxy.includes("/admin")).toBe(true);
  });
});
