import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, list, auth } = vi.hoisted(() => ({
  rpc: vi.fn(),
  list: vi.fn(),
  auth: { user: { id: "actor-1" }, role: "DISPATCH_MANAGER" as string | null },
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/integrations/supabase/client", () => {
  const query = { select: () => query, eq: () => query, is: () => query, order: () => query, limit: () => list() };
  return { supabase: { rpc, from: () => query } };
});

import { DispatchProofPanel } from "../DispatchProofPanel";

const type = (label: RegExp, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const openAndFill = async (onRecorded?: () => void) => {
  render(<DispatchProofPanel onRecorded={onRecorded} />);
  fireEvent.click(await screen.findByRole("button", { name: "Record departure" }));
  type(/^Transporter/, "VRL");
  type(/^LR, AWB/, "LR-9");
  type(/^Gate pass number/, "GP-7");
  type(/^Left the gate/, "2026-12-22T10:30");
};
const save = () => screen.getByRole("button", { name: "Save departure" });

beforeEach(() => {
  auth.role = "DISPATCH_MANAGER";
  rpc.mockReset().mockImplementation((fn: string) => Promise.resolve(fn === "release_order_to_dispatched_v1"
    ? { data: { ok: true }, error: null }
    : { data: [{ dispatch_proof_id: "d1", already_recorded: false }], error: null }));
  list.mockReset().mockResolvedValue({ data: [{ id: "o1", order_number: "OB-101", dispatch_proof_packets: null }], error: null });
});

describe("DispatchProofPanel", () => {
  it("needs the vehicle and driver by road, then saves, marks the order dispatched and reports it", async () => {
    const onRecorded = vi.fn();
    await openAndFill(onRecorded);
    expect(save()).toBeDisabled();
    type(/^Vehicle/, "HR55 1234");
    type(/^Driver name/, "Ravi");
    type(/^Driver phone/, "9000000000");
    list.mockResolvedValue({ data: [], error: null });
    fireEvent.click(save());
    expect(await screen.findByText(/No order is waiting for a departure record/)).toBeInTheDocument();
    expect(onRecorded).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenLastCalledWith("release_order_to_dispatched_v1", expect.objectContaining({ p_order_id: "o1" }));
    expect(rpc).toHaveBeenCalledWith("record_dispatch_proof_packet_v1", expect.objectContaining({
      p_order_id: "o1",
      p_transport_snapshot: {
        transporter: "VRL",
        transport_mode: "ROAD",
        lr_awb_bilty: "LR-9",
        vehicle_number: "HR55 1234",
        driver_name: "Ravi",
        driver_phone: "9000000000",
        tracking_reference: null,
      },
      p_evidence_references: ["GP-7"],
      p_dispatched_at: new Date("2026-12-22T10:30").toISOString(),
      p_actor_id: "actor-1",
    }));
  });

  it("explains that the gate is not finished and keeps the entries", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "DISPATCH_PROOF_GATE_RELEASE_INCOMPLETE" } });
    await openAndFill();
    fireEvent.change(screen.getByLabelText("Sent by"), { target: { value: "COURIER" } });
    fireEvent.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("Security has not released every carton");
    expect(screen.getByLabelText(/^Transporter/)).toHaveValue("VRL");
  });

  it("offers only Mark dispatched when the departure is already saved", async () => {
    list.mockResolvedValue({ data: [{ id: "o1", order_number: "OB-101", dispatch_proof_packets: { id: "d1" } }], error: null });
    render(<DispatchProofPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Mark dispatched" }));
    await waitFor(() => { expect(rpc.mock.calls.map(([fn]) => fn as string)).toEqual(["release_order_to_dispatched_v1"]); });
    expect(screen.queryByRole("button", { name: "Record departure" })).toBeNull();
  });

  it.each(["GATE_SECURITY", "FINANCE_HEAD", null])("offers no form to %s, which Core would refuse", async (role) => {
    auth.role = role;
    render(<DispatchProofPanel />);
    expect(await screen.findByText("Order OB-101")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record departure" })).toBeNull();
  });
});
