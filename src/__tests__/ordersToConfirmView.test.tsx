import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import OrderManagement from "@/pages/admin/OrderManagement";

vi.mock("@/integrations/supabase/client", () => {
  const order = (id: string, status: string) => ({
    id, order_number: id, status, created_at: "2026-12-01T00:00:00.000Z", sales_order_value: 100,
    payment_status: null, advance_paid: null, advance_required: null, company_id: null, company: null,
  });
  const result = { data: [order("SO-WAITING", "submitted"), order("SO-DONE", "delivered")], error: null };
  const query = (): unknown =>
    new Proxy(() => {}, {
      get: (_t, prop) =>
        prop === "then" ? (resolve: (v: typeof result) => void) => { resolve(result); } : () => query(),
    });
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe: () => {} };
  return { supabase: { from: () => query(), rpc: () => query(), channel: () => channel, removeChannel: () => {} } };
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ role: "OWNER", user: { id: "u1" } }) }));
vi.mock("@/hooks/useScopedRealtimeSubscription", () => ({ useScopedRealtimeSubscription: () => {} }));
vi.mock("@/components/admin/OrderLocatorPanel", () => ({ OrderLocatorPanel: () => null, default: () => null }));

afterEach(cleanup);

describe("Order Management, waiting to be confirmed", () => {
  it("lists only submitted orders, each with Confirm Order", async () => {
    render(
      <MemoryRouter initialEntries={["/admin/order-management?view=confirm"]}>
        <OrderManagement />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/1 orders · Waiting to be confirmed|1 order · Waiting to be confirmed/)).toBeTruthy();
    expect(screen.getAllByText("SO-WAITING").length).toBeGreaterThan(0);
    expect(screen.queryByText("SO-DONE")).toBeNull();
    expect(screen.getByRole("button", { name: /confirm order/i })).toBeTruthy();
  });
});
