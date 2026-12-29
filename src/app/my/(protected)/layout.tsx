import type { ReactNode } from "react";
import { requireCustomer } from "@/lib/customer-portal/require-customer";
import CustomerShellNav from "@/components/customer-portal/CustomerShellNav";

/**
 * The real, DB-backed authorization gate for every /my/* page except
 * /my/login and /my/activate (which sit outside this route group).
 * proxy.ts already redirected an unauthenticated visitor away before this
 * ever renders — requireCustomer() is the secure re-check, and also
 * redirects an authenticated-but-unlinked visitor to /my/activate (an
 * expected first-time state, never an inline error here).
 */
export default async function CustomerPortalLayout({ children }: { children: ReactNode }) {
  await requireCustomer();

  return (
    <div className="flex min-h-screen flex-col bg-background-alt">
      <CustomerShellNav />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}
