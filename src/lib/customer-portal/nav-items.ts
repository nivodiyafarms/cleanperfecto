import { findActiveNavItem, type NavMatchMode } from "@/lib/nav/active-path";

export type CustomerNavIconId =
  | "home"
  | "cleanings"
  | "package"
  | "payments"
  | "invoices"
  | "receipts"
  | "consent"
  | "profile"
  | "rewards"
  | "sign-out";

export interface CustomerNavItem {
  href: string;
  label: string;
  icon: CustomerNavIconId;
  match?: NavMatchMode;
}

/**
 * Existing customer portal destinations — labels and hrefs unchanged from
 * the previous protected layout NAV_ITEMS.
 */
export const CUSTOMER_NAV_ITEMS: readonly CustomerNavItem[] = [
  { href: "/my", label: "Home", icon: "home", match: "customer-home" },
  { href: "/my/cleanings", label: "My Cleanings", icon: "cleanings" },
  { href: "/my/package", label: "My Package", icon: "package" },
  { href: "/my/payments", label: "Payments", icon: "payments" },
  { href: "/my/invoices", label: "Invoices", icon: "invoices" },
  { href: "/my/receipts", label: "Receipts", icon: "receipts" },
  { href: "/my/consent", label: "Consent", icon: "consent" },
  { href: "/my/profile", label: "Profile", icon: "profile" },
  { href: "/my/rewards", label: "Rewards", icon: "rewards" },
] as const;

export function getCustomerPageTitle(pathname: string): string {
  return findActiveNavItem(pathname, CUSTOMER_NAV_ITEMS)?.label ?? "My Account";
}
