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
});
