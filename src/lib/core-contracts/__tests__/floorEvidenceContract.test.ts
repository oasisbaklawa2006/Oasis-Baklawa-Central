import { describe, expect, it, vi } from "vitest";
import type { CoreRpcClient } from "../coreRpc";
import { classifyPackingDemand, floorPackingOk, floorReadyToCollect, packingSlaClock, rgsPullOrderMatching } from "../floorEvidenceContract";

const ID = "55555555-5555-4555-8555-555555555555";
function client(result: { data?: unknown; error?: { code?: string; message?: string } | null }) {
  return { rpc: vi.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null }) } as unknown as CoreRpcClient & { rpc: ReturnType<typeof vi.fn> };
}
const flags = { wedding: false, ecommerce: true, b2b: false, bufferReplenishment: false };

describe("floor evidence contracts (Core #679/#680)", () => {
  it("classifies through classify_packing_demand_v1 with its four parameters", async () => {
    const c = client({ data: "ecommerce" });
    expect(await classifyPackingDemand(c, flags)).toEqual({ status: "found", value: "ecommerce" });
    expect(c.rpc).toHaveBeenCalledWith("classify_packing_demand_v1", { p_wedding: false, p_ecommerce: true, p_b2b: false, p_buffer_replenishment: false });
  });

  it("keeps missing or conflicting evidence unresolved (null), never defaulting to ad hoc", async () => {
    expect(await classifyPackingDemand(client({ data: null }), { wedding: false, ecommerce: false, b2b: false, bufferReplenishment: false })).toEqual({ status: "not_evidenced" });
    expect(await classifyPackingDemand(client({ data: null }), { wedding: true, ecommerce: true, b2b: false, bufferReplenishment: false })).toEqual({ status: "not_evidenced" });
    expect(await classifyPackingDemand(client({ data: "mystery" }), flags)).toEqual({ status: "failed", failure: "unknown" });
  });

  it("returns RGS matching lines, and not_evidenced for an empty result", async () => {
    const found = await rgsPullOrderMatching(client({ data: [{ reservation_id: ID, sku: "S1", available: "10", allocated: 4, short: 0, received: null }] }), ID);
    expect(found).toEqual({ status: "found", value: [{ reservationId: ID, sku: "S1", available: 10, allocated: 4, short: 0, received: null }] });
    expect(await rgsPullOrderMatching(client({ data: [] }), ID)).toEqual({ status: "not_evidenced" });
  });

  it("reads packing_ok and ready_to_collect as evidence only, keeping the acknowledgement time Core returns", async () => {
    const ok = await floorPackingOk(client({ data: [{ event_type: "packing_ok", source_id: ID, occurred_at: "2026-12-09T08:00:00Z", acknowledged_at: null }] }), ID);
    expect(ok).toEqual({ status: "found", value: { eventType: "packing_ok", sourceId: ID, occurredAt: "2026-12-09T08:00:00Z", acknowledgedAt: null, status: null } });
    const ready = await floorReadyToCollect(client({ data: [{ event_type: "ready_to_collect", source_id: ID, occurred_at: "2026-12-09T09:00:00Z", acknowledged_at: "2026-12-09T09:30:00Z", status: "declared" }] }), ID);
    expect(ready.status).toBe("found");
    expect(await floorPackingOk(client({ data: [] }), ID)).toEqual({ status: "not_evidenced" });
    expect(await floorReadyToCollect(client({ data: [{ event_type: "packing_ok", source_id: ID }] }), ID)).toEqual({ status: "failed", failure: "unknown" });
  });

  it("reads the SLA clock and leaves absent target/due as null", async () => {
    const c = client({ data: [{ started_at: "2026-12-09T06:00:00Z", target_at: "2026-12-09T12:00:00Z", due_at: "2026-12-09T13:00:00Z" }] });
    expect(await packingSlaClock(c, "ecommerce", "2026-12-09T06:00:00Z", null)).toEqual({ status: "found", value: { startedAt: "2026-12-09T06:00:00Z", targetAt: "2026-12-09T12:00:00Z", dueAt: "2026-12-09T13:00:00Z" } });
    expect(c.rpc).toHaveBeenCalledWith("packing_sla_clock_v1", { p_bucket: "ecommerce", p_released_at: "2026-12-09T06:00:00Z", p_committed_due_at: null });
    expect(await packingSlaClock(client({ data: [] }), "adhoc", "2026-12-09T06:00:00Z", null)).toEqual({ status: "not_evidenced" });
  });

  it("is unavailable, never fabricated, when any RPC is not deployed or the id is invalid", async () => {
    const missing = { code: "PGRST202", message: "Could not find the function" };
    expect(await rgsPullOrderMatching(client({ error: missing }), ID)).toEqual({ status: "failed", failure: "unavailable" });
    expect(await floorPackingOk(client({ error: missing }), ID)).toEqual({ status: "failed", failure: "unavailable" });
    expect(await classifyPackingDemand(client({ error: missing }), flags)).toEqual({ status: "failed", failure: "unavailable" });
    const c = client({ data: [] });
    expect(await floorReadyToCollect(c, "nope")).toEqual({ status: "failed", failure: "invalid" });
    expect(c.rpc).not.toHaveBeenCalled();
  });
});

describe("exact floor evidence identity", () => {
  it("rejects mismatched, duplicated and malformed evidence", async () => {
    const valid = { event_type: "packing_ok", source_id: ID, occurred_at: "2026-12-09T08:00:00Z", acknowledged_at: null };
    for (const data of [[{ ...valid, source_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }], [valid, valid], [{ ...valid, occurred_at: null }], [{ ...valid, acknowledged_at: "invalid" }]]) {
      expect(await floorPackingOk(client({ data }), ID)).toEqual({ status: "failed", failure: "unknown" });
    }
  });
});

describe("floor evidence timestamp integrity", () => {
  const valid = { event_type: "packing_ok", source_id: ID, occurred_at: "2026-12-09T08:00:00Z", acknowledged_at: null };
  it.each(["2026", "2026-12-09", "2026-12-09T08:00:00", "2026-02-29T08:00:00Z", "2026-04-31T08:00:00Z", "2026-12-09T24:00:00Z", "2026-12-09T08:60:00Z", "2026-12-09T08:00:00+24:00"])("rejects incomplete or invalid timestamp %s in either field", async (timestamp) => {
    expect(await floorPackingOk(client({ data: [{ ...valid, occurred_at: timestamp }] }), ID)).toEqual({ status: "failed", failure: "unknown" });
    expect(await floorPackingOk(client({ data: [{ ...valid, acknowledged_at: timestamp }] }), ID)).toEqual({ status: "failed", failure: "unknown" });
  });
  it.each(["2024-02-29T08:00:00Z", "2026-12-09T08:00:00.123456+05:30", "2026-12-09T08:00:00.1-04:00"])("preserves valid Core timestamps %s", async (timestamp) => {
    const result = await floorPackingOk(client({ data: [{ ...valid, occurred_at: timestamp, acknowledged_at: timestamp }] }), ID);
    expect(result).toEqual({ status: "found", value: { eventType: "packing_ok", sourceId: ID, occurredAt: timestamp, acknowledgedAt: timestamp, status: null } });
  });
});
