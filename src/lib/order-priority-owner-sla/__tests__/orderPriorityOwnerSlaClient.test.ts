import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchOrderPriorityOwnerSlaFactsBatch } from "../orderPriorityOwnerSlaClient";
const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));

describe("Point74 commercial facts reporting", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.from.mockImplementation((table: string) => ({
      select: () => ({
        in: async () => ({
          data: table === "orders" ? [{
            id: "ord-1", dispatch_urgency: "standard", company_id: null,
          }] : [],
          error: null,
        }),
      }),
    }));
  });

  it("reports a failed commercial read even when local facts can be projected", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: "permission denied" } });
    const unavailable = vi.fn();
    const result = await fetchOrderPriorityOwnerSlaFactsBatch(["ord-1"], "2026-01-03", unavailable);
    expect(unavailable).toHaveBeenCalledOnce();
    expect(result.get("ord-1")?.sla.overdue).toBe(false);
  });

  it("retains overdue commercial promised dates when available", async () => {
    db.rpc.mockResolvedValue({ data: [{
      order_id: "ord-1", promised_dispatch_date: "2026-01-02", requested_dispatch_date: null,
    }], error: null });
    const unavailable = vi.fn();
    const result = await fetchOrderPriorityOwnerSlaFactsBatch(["ord-1"], "2026-01-03", unavailable);
    expect(unavailable).not.toHaveBeenCalled();
    expect(result.get("ord-1")?.sla).toMatchObject({
      dueDate: "2026-01-02", overdue: true, provenance: "core_commercial_facts_promised_dispatch",
    });
  });
});
