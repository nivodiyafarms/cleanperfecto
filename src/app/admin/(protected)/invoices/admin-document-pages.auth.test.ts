import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Admin invoice/receipt detail pages must gate on requireAdmin before loading
 * any document. Full redirect behavior is covered by the protected admin layout
 * + requireAdmin unit tests; this guards against accidental removal of the
 * page-level requireAdmin() call.
 */
describe("admin invoice and receipt detail auth", () => {
  it("invoice detail page calls requireAdmin before loading the document", () => {
    const source = readFileSync(
      resolve(__dirname, "[invoiceId]/page.tsx"),
      "utf8"
    );
    expect(source).toContain('import { requireAdmin } from "@/lib/admin/require-admin"');
    expect(source).toMatch(/await requireAdmin\(\)/);
    expect(source.indexOf("await requireAdmin()")).toBeLessThan(
      source.indexOf("findInvoiceById")
    );
  });

  it("receipt detail page calls requireAdmin before loading the document", () => {
    const source = readFileSync(
      resolve(__dirname, "../receipts/[receiptId]/page.tsx"),
      "utf8"
    );
    expect(source).toContain('import { requireAdmin } from "@/lib/admin/require-admin"');
    expect(source).toMatch(/await requireAdmin\(\)/);
    expect(source.indexOf("await requireAdmin()")).toBeLessThan(
      source.indexOf("findReceiptById")
    );
  });

  it("shared ReceiptDocument already includes PrintButton (admin page reuses it; customer pages unchanged)", () => {
    const source = readFileSync(
      resolve(__dirname, "../../../../components/invoicing/ReceiptDocument.tsx"),
      "utf8"
    );
    expect(source).toContain('import PrintButton from "./PrintButton"');
    expect(source).toContain("<PrintButton");
  });
});
