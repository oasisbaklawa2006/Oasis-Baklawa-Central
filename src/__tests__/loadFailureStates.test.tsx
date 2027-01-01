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
vi.mock("@/hooks/useAuth", () => {
  // One object for every call, as in the app: a new user each render would make pages reload without end.
  const auth = { user: { id: "u1" }, role: "SUPER_ADMIN", roles: ["SUPER_ADMIN"], profile: null, loading: false };
  return { useAuth: () => auth };
});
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

/** The failure must not sit next to text or a count that says there is nothing there. */
const NEVER_BESIDE_A_FAILURE: [string, () => Promise<{ default: ComponentType }>, RegExp[]][] = [
  ["settings", () => import("@/pages/admin/AdminSettings"), [/No company settings have been saved/]],
  ["pricing", () => import("@/pages/admin/AdminPricing"), [/0 of 0 products/, /No products found/, /Every product has a buyer price/]],
  ["procurement queue", () => import("@/pages/admin/ThreePgsProcurementQueue"), [/No open P&A assembly requirements/, /No pending demand/, /No procurement requirements yet/]],
  ["procurement queue with its command centre", () => import("@/pages/admin/ThreePgsProcurementQueueComposition"), [/No procurement requirements/, /No open P&A requirements/, /0Available/, /0Open procurement/]],
  ["sales console", () => import("@/pages/sales/SalesDashboard"), [/No approved companies found/]],
];

describe("a failed read never reads as empty", () => {
  it.each(NEVER_BESIDE_A_FAILURE)("%s", async (_name, load, forbidden) => {
    const { default: Page } = await load();
    const { container } = render(
      <MemoryRouter>
        <Page />
      </MemoryRouter>,
    );
    expect((await screen.findAllByText(/^Could not load .+\.$/, {}, { timeout: 5000 })).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: /try again/i }).length).toBeGreaterThan(0);
    for (const text of forbidden) expect(container.textContent).not.toMatch(text);
  }, 20000);
});

it("the production station says the queue is unavailable instead of \"No Pending Jobs\"", async () => {
  const { default: Page } = await import("@/pages/admin/OperationsController");
  const { container } = render(
    <MemoryRouter>
      <Page />
    </MemoryRouter>,
  );
  expect(await screen.findByText("Production queue unavailable", {}, { timeout: 5000 })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  expect(screen.getAllByText("Jobs could not be loaded").length).toBeGreaterThan(0);
  expect(container.textContent).not.toMatch(/No Pending Jobs|No Active Jobs|Accept jobs from/);
}, 20000);
