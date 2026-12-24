import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, invoke, list, auth } = vi.hoisted(() => ({
  rpc: vi.fn(),
  invoke: vi.fn(),
  list: vi.fn(),
  auth: { user: { id: "actor-1" }, role: "DISPATCH_MANAGER" as string | null },
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/integrations/supabase/client", () => {
  const query = { select: () => query, is: () => query, order: () => query, limit: () => list() };
  return { supabase: { rpc, functions: { invoke }, from: () => query } };
});

import { DeliveryProofPanel } from "../DeliveryProofPanel";

const waiting = {
  data: [{
    order_id: "o1",
    dispatched_at: "2026-12-20T05:00:00Z",
    transport_snapshot: { transporter: "VRL", lr_awb_bilty: "LR-9" },
    orders: { order_number: "OB-101" },
    delivery_proofs: [],
  }],
  error: null,
};
const open = async () => {
  render(<DeliveryProofPanel />);
  fireEvent.click(await screen.findByRole("button", { name: "Record delivery" }));
};
const fill = () => {
  fireEvent.change(screen.getByLabelText("Delivered on"), { target: { value: "2026-12-22T10:30" } });
  fireEvent.change(screen.getByLabelText("Received by"), { target: { value: " Asha, store manager " } });
  fireEvent.change(screen.getByLabelText(/Proof reference/), { target: { value: "POD-55, https://example.test/pod.jpg" } });
};

beforeEach(() => {
  auth.role = "DISPATCH_MANAGER";
  rpc.mockReset().mockResolvedValue({ data: [{ delivery_proof_id: "p1", already_recorded: false }], error: null });
  invoke.mockReset().mockResolvedValue({ data: { success: true }, error: null });
  list.mockReset().mockResolvedValue(waiting);
});

describe("DeliveryProofPanel", () => {
  it("saves a complete proof once, then asks Core for the delivered notice", async () => {
    await open();
    const confirm = screen.getByRole("button", { name: "Confirm delivery" });
    expect(confirm).toBeDisabled();
    fill();
    list.mockResolvedValue({ data: [], error: null });
    fireEvent.click(confirm);
    expect(await screen.findByText(/No dispatched orders are waiting/)).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("record_delivery_proof_v1", expect.objectContaining({
      p_order_id: "o1",
      p_delivered_at: new Date("2026-12-22T10:30").toISOString(),
      p_recipient_reference: "Asha, store manager",
      p_evidence_references: ["POD-55", "https://example.test/pod.jpg"],
      p_actor_id: "actor-1",
    }));
    expect(invoke).toHaveBeenCalledWith("notify-event", {
      body: { event: "order_status_notice", orderId: "o1", notice: "order_delivered" },
      timeout: 20_000,
    });
  });

  it("keeps another order's form open when an earlier save finishes", async () => {
    const [first] = waiting.data;
    list.mockResolvedValue({ data: [first, { ...first, order_id: "o2", orders: { order_number: "OB-102" } }], error: null });
    let finish: (value: unknown) => void = () => {};
    rpc.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(<DeliveryProofPanel />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Record delivery" }))[0]);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Confirm delivery" }));
    fireEvent.click(screen.getByRole("button", { name: "Record delivery" }));
    fill();
    finish({ data: [{ delivery_proof_id: "p1", already_recorded: true }], error: null });
    await waitFor(() => { expect(list).toHaveBeenCalledTimes(2); });
    expect(screen.getByLabelText("Received by")).toHaveValue(" Asha, store manager ");
  });

  it("loads again when a dispatch has just been recorded", async () => {
    list.mockResolvedValue({ data: [], error: null });
    const view = render(<DeliveryProofPanel refreshKey={0} />);
    await screen.findByText(/No dispatched orders are waiting/);
    list.mockResolvedValue(waiting);
    view.rerender(<DeliveryProofPanel refreshKey={1} />);
    expect(await screen.findByText("Order OB-101")).toBeInTheDocument();
  });

  it("asks for no notice when the same proof was already saved", async () => {
    rpc.mockResolvedValue({ data: [{ delivery_proof_id: "p1", already_recorded: true }], error: null });
    await open();
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Confirm delivery" }));
    await waitFor(() => { expect(list).toHaveBeenCalledTimes(2); });
    expect(invoke).not.toHaveBeenCalled();
  });

  it("explains a refusal, keeps the entries and sends nothing", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "DELIVERY_PROOF_DISPATCH_BINDING_INVALID" } });
    await open();
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Confirm delivery" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("earlier than the dispatch time");
    expect(screen.getByLabelText("Received by")).toHaveValue(" Asha, store manager ");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("shows the list without the form to roles Core would refuse", async () => {
    auth.role = "FINANCE_HEAD";
    render(<DeliveryProofPanel />);
    expect(await screen.findByText("Order OB-101")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record delivery" })).toBeNull();
  });

  it("says when the list can't be loaded instead of showing it as empty", async () => {
    list.mockResolvedValue({ data: null, error: { message: "offline" } });
    render(<DeliveryProofPanel />);
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be loaded");
    expect(screen.queryByText(/No dispatched orders/)).toBeNull();
  });
});
