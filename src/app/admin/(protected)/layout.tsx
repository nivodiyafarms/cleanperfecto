import type { ReactNode } from "react";
import { signOutAction } from "@/lib/admin/actions/auth-actions";
import { AdminUnauthorizedError, requireAdmin } from "@/lib/admin/require-admin";
import EnvironmentBanner from "@/components/admin/EnvironmentBanner";
import AdminShellNav from "@/components/admin/AdminShellNav";

/**
 * The real, DB-backed authorization gate for every /admin/* page except
 * /admin/login (which sits outside this route group). proxy.ts already
 * redirected any unauthenticated visitor away before this ever renders —
 * this is the secure re-check (see require-admin.ts's own doc comment on
 * why Proxy alone isn't sufficient). An authenticated-but-non-admin user
 * gets an inline "access denied" screen here, never a redirect loop.
 */
export default async function AdminProtectedLayout({ children }: { children: ReactNode }) {
  let unauthorized = false;
  let role = "admin";
  try {
    const session = await requireAdmin();
    role = session.role;
  } catch (error) {
    if (error instanceof AdminUnauthorizedError) {
      unauthorized = true;
    } else {
      throw error;
    }
  }

  if (unauthorized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background-alt px-4">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-8 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-foreground">Access denied</h1>
          <p className="mt-2 text-sm text-muted">
            You&apos;re signed in, but this account doesn&apos;t have admin access to CleanPerfecto operations.
          </p>
          <form action={signOutAction} className="mt-6">
            <button
              type="submit"
              className="w-full rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-background-alt"
            >
              Sign out
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background-alt">
      <div className="print:hidden">
        <EnvironmentBanner />
      </div>
      <AdminShellNav role={role} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}
