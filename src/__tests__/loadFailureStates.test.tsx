import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ComponentType } from "react";

/** Every read fails. A page must say so instead of showing an empty list or zero totals. */
vi.mock("@/integrations/supabase/client", () => {
  const failed = { data: null, count: null, error: { message: "read failed", code: "XX000" } };
  const query = (): unknown =>
    new Proxy(() => {}, {
      get: (_t, prop) =>
        prop === "then" ? (resolve: (v: typeof failed) => void) => { resolve(failed); } : () => query(),
    });
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe: () => {} };
  return {
    supabase: {
      from: () => query(),
      rpc: () => query(),
      channel: () => channel,
      removeChannel: () => {},
      auth: {
        mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: null, error: null }), listFactors: async () => ({ data: null, error: null }) },
        getSession: async () => ({ data: { session: null }, error: null }),
        getUser: async () => ({ data: { user: null }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
    },
  };
});
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "u1" }, role: "SUPER_ADMIN", roles: ["SUPER_ADMIN"], profile: null, loading: false }),
}));
vi.mock("@/components/TopNavBar", () => ({ default: () => null, TopNavBar: () => null }));

const PAGES: [string, () => Promise<{ default: ComponentType }>][] = [
  ["products", () => import("@/pages/admin/AdminProducts")],
  ["pricing", () => import("@/pages/admin/AdminPricing")],
  ["factory control", () => import("@/pages/admin/AdminOperations")],
  ["orders", () => import("@/pages/admin/OrderManagement")],
  ["accounts release", () => import("@/pages/admin/AdminAccountsRelease")],
  ["MOQ rules", () => import("@/pages/admin/AdminMOQ")],
  ["exchange rates", () => import("@/pages/admin/AdminCurrency")],
  ["support", () => import("@/pages/admin/AdminSupport")],
  ["audit trail", () => import("@/pages/admin/AdminAudit")],
  ["merchandising", () => import("@/pages/admin/AdminMerchandising")],
  ["announcements", () => import("@/pages/admin/AdminAnnouncements")],
  ["blocked dates", () => import("@/pages/admin/AdminLogistics")],
  ["notifications", () => import("@/pages/admin/AdminNotifications")],
  ["catalogue approvals", () => import("@/pages/admin/ApprovalInbox")],
  ["third party store", () => import("@/pages/admin/ThirdPartyStore")],
  ["factory stock", () => import("@/pages/admin/AdminInventory")],
  ["target vs actual", () => import("@/pages/admin/TargetVsActual")],
  ["finance", () => import("@/pages/admin/AdminFinance")],
];

afterEach(cleanup);

describe("a failed read is shown as a failure", () => {
  it.each(PAGES)("%s", async (_name, load) => {
    const { default: Page } = await load();
    render(
      <MemoryRouter>
        <Page />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/^Could not load .+\.$/, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole("button", { name: /try again/i })).toBeTruthy();
    expect(screen.getAllByRole("heading").length).toBeGreaterThan(0);
  }, 20000);
});
