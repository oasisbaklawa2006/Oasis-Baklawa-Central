import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ role: "PACKING_SUPERVISOR", list: vi.fn(), line: vi.fn(), ready: vi.fn(), toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ role: h.role }) }));
vi.mock("@/hooks/useLanguage", () => ({ useLanguage: () => ({ t: (key: string) => key }) }));
vi.mock("@/integrations/supabase/client", () => {
  const query = { select: () => query, in: () => query, order: () => h.list() as unknown };
  return { supabase: { from: () => query } };
});
vi.mock("@/lib/order-authority/packingAuthorityClient", () => ({ completeOrderLinePacking: h.line }));
vi.mock("@/lib/order-authority/orderAuthorityClient", () => ({ releaseOrderToPackedReady: h.ready, clearOrderForDispatch: vi.fn() }));

import AdminPackingDispatch from "../AdminPackingDispatch";

const order = {
  id: "o1", order_number: "OB-101", status: "in_production", requested_dispatch_date: null, company: { business_name: "Sweet Shop" },
  order_items: [
    { id: "i1", quantity: 5, actual_packed_qty: 5, production_status: "completed", product: { name: "Pista" } },
    { id: "i2", quantity: 3, actual_packed_qty: 0, production_status: "in_production", product: { name: "Cashew" } },
  ],
};
const confirm = async () => {
  render(<MemoryRouter><AdminPackingDispatch /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: /Confirm packed/ }));
};

beforeEach(() => {
  vi.clearAllMocks();
  h.role = "PACKING_SUPERVISOR";
  h.list.mockResolvedValue({ data: [order], error: null });
  h.ready.mockResolvedValue({});
});

describe("packing queue", () => {
  it("confirms only the items still open, then moves the order on", async () => {
    h.line.mockResolvedValue({ packedQty: 3, complete: true });
    await confirm();
    await waitFor(() => { expect(h.ready).toHaveBeenCalledWith("o1"); });
    expect(h.line.mock.calls).toEqual([["i2"]]);
  });

  it("keeps the order in packing while an item is short, and names it", async () => {
    h.line.mockResolvedValue({ packedQty: 1, complete: false });
    await confirm();
    await waitFor(() => { expect(h.toast.warning).toHaveBeenCalledWith("OB-101 is not fully packed yet", expect.objectContaining({ description: "Cashew: 1 of 3 packed so far." })); });
    expect(h.ready).not.toHaveBeenCalled();
  });

  it("offers no confirm button to roles Core refuses", async () => {
    h.role = "SALES_EXECUTIVE";
    render(<MemoryRouter><AdminPackingDispatch /></MemoryRouter>);
    expect(await screen.findByText(/OB-101/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Confirm packed/ })).toBeNull();
  });

  it("shows a load failure instead of an empty queue", async () => {
    h.list.mockResolvedValue({ data: null, error: { message: "Failed to fetch" } });
    render(<MemoryRouter><AdminPackingDispatch /></MemoryRouter>);
    expect(await screen.findByText(/No connection/)).toBeInTheDocument();
  });
});
