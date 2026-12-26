import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), list: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/lib/dispatchGovernedRpc", () => {
  const query = { select: () => query, in: () => query, order: () => query, limit: () => h.list() as unknown };
  return { dispatchGovernedRpc: { rpc: h.rpc }, dispatchDb: { from: () => query } };
});

import { StartShipmentCard } from "../StartShipmentCard";

const order = {
  id: "o1", order_number: "OB-101", company_id: "c1", company: { business_name: "Sweet Shop" },
  order_items: [
    { id: "i1", quantity: 10, actual_packed_qty: 10, product: { name: "Pista" } },
    { id: "i2", quantity: 5, actual_packed_qty: 0, product: { name: "Cashew" } },
  ],
  consignments: [
    { status: "draft", lines: [{ order_item_id: "i1", selected_qty: 4 }, { order_item_id: "i2", selected_qty: 5 }] },
    { status: "cancelled", lines: [{ order_item_id: "i1", selected_qty: 6 }] },
  ],
};
const onCreated = vi.fn(() => Promise.resolve());

beforeEach(() => {
  vi.clearAllMocks();
  h.list.mockResolvedValue({ data: [order], error: null });
  h.rpc.mockResolvedValue({ data: { id: "c9", consignment_number: "OB-101-DC-02" }, error: null });
});

describe("StartShipmentCard", () => {
  it("offers only what no other live shipment has taken, and starts with it", async () => {
    render(<StartShipmentCard initialOrderId="o1" onCreated={onCreated} />);
    expect(await screen.findByLabelText(/Pista/)).toHaveValue(6);
    expect(screen.queryByLabelText(/Cashew/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start shipment" }));
    await waitFor(() => { expect(onCreated).toHaveBeenCalledWith("c9"); });
    expect(h.rpc).toHaveBeenCalledWith("create_b2b_dispatch_consignment", expect.objectContaining({
      p_order_id: "o1", p_dispatch_mode: "road_transporter", p_lines: [{ order_item_id: "i1", selected_qty: 6 }],
    }));
  });

  it.each([["7", "Pista: enter 0 to 6."], ["0", "Enter a quantity for at least one item."]])("refuses a quantity of %s without calling Core", async (value, message) => {
    render(<StartShipmentCard initialOrderId="o1" onCreated={onCreated} />);
    fireEvent.change(await screen.findByLabelText(/Pista/), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Start shipment" }));
    expect(h.toast.error).toHaveBeenCalledWith(message);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("can't start without an order", async () => {
    render(<StartShipmentCard initialOrderId={null} onCreated={onCreated} />);
    expect(await screen.findByRole("button", { name: "Start shipment" })).toBeDisabled();
  });

  it("keeps the same request id when Core's answer was lost", async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: "Failed to fetch" } });
    render(<StartShipmentCard initialOrderId="o1" onCreated={onCreated} />);
    await screen.findByLabelText(/Pista/);
    fireEvent.click(screen.getByRole("button", { name: "Start shipment" }));
    await waitFor(() => { expect(h.toast.error).toHaveBeenCalledWith("No connection. Check the internet and try again."); });
    fireEvent.click(screen.getByRole("button", { name: "Start shipment" }));
    await waitFor(() => { expect(h.rpc).toHaveBeenCalledTimes(2); });
    const ids = h.rpc.mock.calls.map(([, args]) => (args as { p_correlation_id: string }).p_correlation_id);
    expect(ids[0]).toBe(ids[1]);
  });

  it("says when nothing is waiting", async () => {
    h.list.mockResolvedValue({ data: [], error: null });
    render(<StartShipmentCard initialOrderId={null} onCreated={onCreated} />);
    expect(await screen.findByText("No order is waiting for a shipment.")).toBeInTheDocument();
  });
});
