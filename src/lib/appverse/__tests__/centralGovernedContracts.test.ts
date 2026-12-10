import { describe, expect, it, vi } from "vitest";
import {
  listMyOpsTriageSnoozes,
  readPackingOk,
  readPackingSlaClock,
  readReadyToCollect,
  recallOpsTriageItem,
  snoozeOpsTriageItem,
} from "../centralGovernedContracts";

function client(result: { data: unknown; error: { message?: string } | null }) {
  return { rpc: vi.fn().mockResolvedValue(result) };
}

describe("Core-owned Central adapters", () => {
  it("uses Core triage producer item IDs for the snooze lifecycle", async () => {
    const db = client({ data: [{ item_id: "triage-uuid", snoozed_until: "2026-12-10T12:00:00Z" }], error: null });
    await expect(listMyOpsTriageSnoozes(db)).resolves.toEqual({
      data: [{ item_id: "triage-uuid", snoozed_until: "2026-12-10T12:00:00Z" }], error: null,
    });
    await snoozeOpsTriageItem(db, "triage-uuid", "2026-12-10T12:00:00Z");
    await recallOpsTriageItem(db, "triage-uuid");
    expect(db.rpc.mock.calls).toEqual([
      ["list_my_ops_triage_snoozes_v1"],
      ["snooze_ops_triage_item_v1", { p_item_id: "triage-uuid", p_until: "2026-12-10T12:00:00Z" }],
      ["recall_ops_triage_item_v1", { p_item_id: "triage-uuid", p_actor_id: null }],
    ]);
  });

  it("rejects missing triage identity without calling Core", async () => {
    const db = client({ data: null, error: null });
    await expect(snoozeOpsTriageItem(db, " ", "2026-12-10T12:00:00Z")).resolves.toContain("item ID");
    await expect(recallOpsTriageItem(db, "")).resolves.toContain("item ID");
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("reads only Core floor event and SLA projections", async () => {
    const db = client({ data: [{ event_type: "packing_ok", source_id: "issue-1", occurred_at: "t", acknowledged_at: null }], error: null });
    await readPackingOk(db, "issue-1");
    await readReadyToCollect(db, "handoff-1");
    await readPackingSlaClock(db, "ecommerce", "released", null);
    expect(db.rpc.mock.calls).toEqual([
      ["floor_packing_ok_v1", { p_issue_id: "issue-1" }],
      ["floor_ready_to_collect_v1", { p_handoff_id: "handoff-1" }],
      ["packing_sla_clock_v1", { p_bucket: "ecommerce", p_released_at: "released", p_committed_due_at: null }],
    ]);
  });

  it("preserves Core errors instead of inventing event or clock values", async () => {
    const db = client({ data: null, error: { message: "permission denied" } });
    await expect(readReadyToCollect(db, "handoff-1")).resolves.toEqual({ data: [], error: "permission denied" });
    await expect(readPackingSlaClock(db, "b2b", "released", null)).resolves.toEqual({ data: null, error: "permission denied" });
  });
});
