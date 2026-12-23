import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const from = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...a: unknown[]) => rpc(...a), from: (...a: unknown[]) => from(...a) },
}));

import { fetchOpenDisputes, resolveLedgerDispute } from "../ledgerDisputeClient";

describe("ledgerDisputeClient", () => {
  beforeEach(() => {
    rpc.mockReset();
    from.mockReset();
  });

  it("resolves through the governed RPC with a stable idempotency key", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    await resolveLedgerDispute("d-1", "  agreed with client  ");
    expect(rpc).toHaveBeenCalledWith(
      "transition_ledger_dispute_v1",
      expect.objectContaining({
        p_dispute_id: "d-1",
        p_transition: "RESOLVED",
        p_notes: "agreed with client",
        p_idempotency_key: "central-resolve-d-1",
      }),
    );
    expect(from).not.toHaveBeenCalled();
  });

  it("returns the RPC error", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "FINANCE_CLEARANCE_ROLE_REQUIRED" } });
    await expect(resolveLedgerDispute("d-1", "notes here")).resolves.toEqual({
      error: { message: "FINANCE_CLEARANCE_ROLE_REQUIRED" },
    });
  });

  it("reads open disputes from the authority view, not the frozen status column", async () => {
    from.mockReturnValue({ select: () => ({ in: () => Promise.resolve({ data: [], error: null }) }) });
    await expect(fetchOpenDisputes()).resolves.toEqual({ data: [], error: null, count: 0 });
    expect(from).toHaveBeenCalledWith("ledger_dispute_authority_v1");
    expect(from).toHaveBeenCalledTimes(1);
  });

  it("returns the dispute rows for the open ids", async () => {
    const statusFilter = vi.fn(() => Promise.resolve({ data: [{ dispute_id: "d-1" }], error: null, count: 1 }));
    const idFilter = vi.fn(() => ({ order: () => Promise.resolve({ data: [{ id: "d-1" }], error: null }) }));
    from.mockReturnValueOnce({ select: () => ({ in: statusFilter }) }).mockReturnValueOnce({ select: () => ({ in: idFilter }) });
    await expect(fetchOpenDisputes()).resolves.toEqual({ data: [{ id: "d-1" }], error: null, count: 1 });
    expect(statusFilter).toHaveBeenCalledWith("current_status", ["OPEN", "INVESTIGATING"]);
    expect(idFilter).toHaveBeenCalledWith("id", ["d-1"]);
  });

  it("looks up many open disputes in bounded batches", async () => {
    const open = Array.from({ length: 450 }, (_, i) => ({ dispute_id: `d-${i}` }));
    const statusFilter = () => Promise.resolve({ data: open, error: null, count: 450 });
    const idFilter = vi.fn((_column: string, ids: string[]) => ({
      order: () => Promise.resolve({ data: ids.map((id) => ({ id })), error: null }),
    }));
    from.mockImplementation((relation: string) => ({
      select: () => ({ in: relation === "ledger_disputes" ? idFilter : statusFilter }),
    }));
    const result = await fetchOpenDisputes();
    expect(idFilter.mock.calls.map(([, ids]) => ids.length)).toEqual([200, 200, 50]);
    expect(result.data).toHaveLength(450);
    expect(result.count).toBe(450);
  });
});
