import { describe, expect, it } from "vitest";
import { CUSTOMER_NAV_ITEMS, getCustomerPageTitle } from "./nav-items";

describe("customer nav items", () => {
  it("keeps the existing destination labels and routes", () => {
    expect(CUSTOMER_NAV_ITEMS.map((item) => [item.label, item.href])).toEqual([
      ["Home", "/my"],
      ["My Cleanings", "/my/cleanings"],
      ["My Package", "/my/package"],
      ["Payments", "/my/payments"],
      ["Invoices", "/my/invoices"],
      ["Receipts", "/my/receipts"],
      ["Consent", "/my/consent"],
      ["Profile", "/my/profile"],
      ["Rewards", "/my/rewards"],
    ]);
  });

  it("titles nested pages from their parent section", () => {
    expect(getCustomerPageTitle("/my")).toBe("Home");
    expect(getCustomerPageTitle("/my/cleanings")).toBe("My Cleanings");
    expect(getCustomerPageTitle("/my/invoices/inv-1")).toBe("Invoices");
    expect(getCustomerPageTitle("/my/receipts/r1")).toBe("Receipts");
    expect(getCustomerPageTitle("/my/unknown")).toBe("My Account");
  });
});
