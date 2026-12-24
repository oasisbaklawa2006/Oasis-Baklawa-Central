import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GovernedOrderChangePanel } from "../GovernedOrderChangePanel";

const h = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "actor-1" }, role: "ADMIN" }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: h.rpc,
    from: () => ({ select: () => ({ eq: async () => ({ data: [{ id: "line-1", quantity: 10, product: { name: "Pistachio Midya" } }], error: null }) }) }),
  },
}));

const facts = {
  order_id: "order-1", order_number: "SO-1", order_status: "submitted", commercial_version_id: null, commercial_version_number: 0,
  frozen_sales_order_value: 100, finance_status: null, production_cutoff_reached: false, packing_cutoff_reached: false, dispatch_cutoff_reached: false,
  amendment_allowed: true, cancellation_allowed: true, substitution_allowed: true, blockers: [],
};
const answer = (over: object, change: unknown = { ok: true }) =>
  h.rpc.mockImplementation(async (name: string) => ({ data: name === "get_order_amendment_facts_v1" ? { ...facts, ...over } : change, error: null }));
const sent = (name: string) => h.rpc.mock.calls.filter(([fn]) => fn === name).map(([, args]) => args);

describe("GovernedOrderChangePanel", () => {
  beforeEach(() => h.rpc.mockReset());

  it("sends the new quantity, not the old one, for an order without a commercial version", async () => {
    answer({});
    const onChanged = vi.fn();
    render(<GovernedOrderChangePanel orderId="order-1" onChanged={onChanged} />);
    fireEvent.click(await screen.findByRole("button", { name: /change quantity/i }));
    fireEvent.change(screen.getByLabelText("Order line"), { target: { value: "line-1" } });
    fireEvent.change(screen.getByLabelText("New quantity"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Customer asked" } });
    fireEvent.click(screen.getByRole("button", { name: "Save change" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    expect(sent("request_order_amendment_v1")[0]).toMatchObject({
      p_commercial_version_id: null, p_line_changes: [{ order_item_id: "line-1", new_quantity: 4, remove: false }],
    });
  });

  it("asks once more before requesting a cancellation", async () => {
    answer({}, { ok: true, pending_approval: true });
    render(<GovernedOrderChangePanel orderId="order-1" onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel the order" }));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Duplicate order" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel this order" }));
    expect(sent("request_order_cancellation_v1")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Yes, request cancellation" }));
    await waitFor(() => expect(sent("request_order_cancellation_v1")).toHaveLength(1));
  });

  it("lets a different admin confirm, and not the person who asked", async () => {
    answer({ cancellation_request: { requested_by: "actor-1", requested_by_name: "Me", reason: "Duplicate" } });
    const first = render(<GovernedOrderChangePanel orderId="order-1" />);
    expect(await screen.findByText(/You asked to cancel/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel the order" })).not.toBeInTheDocument();
    first.unmount();

    answer({ cancellation_request: { requested_by: "someone-else", requested_by_name: "Asha", reason: "Duplicate" } });
    render(<GovernedOrderChangePanel orderId="order-1" />);
    expect(await screen.findByText(/Asha asked to cancel/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel the order" })).toBeInTheDocument();
  });

  it("shows why an order is closed to changes and offers no action", async () => {
    answer({
      amendment_allowed: false, cancellation_allowed: false, substitution_allowed: false,
      blockers: [{ code: "PAYMENT_RECORDED", message: "A payment is recorded on this order." }],
    });
    render(<GovernedOrderChangePanel orderId="order-1" />);
    expect(await screen.findByText("A payment is recorded on this order.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("keeps the form open when Core refuses", async () => {
    answer({}, { ok: false, blockers: [{ code: "STOCK_RESERVED", message: "Stock is reserved for this order." }] });
    const onChanged = vi.fn();
    render(<GovernedOrderChangePanel orderId="order-1" onChanged={onChanged} />);
    fireEvent.click(await screen.findByRole("button", { name: /change quantity/i }));
    fireEvent.change(screen.getByLabelText("Order line"), { target: { value: "line-1" } });
    fireEvent.click(screen.getByLabelText(/remove this line/i));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Customer asked" } });
    fireEvent.click(screen.getByRole("button", { name: "Save change" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Stock is reserved for this order.");
    expect(onChanged).not.toHaveBeenCalled();
  });
});
