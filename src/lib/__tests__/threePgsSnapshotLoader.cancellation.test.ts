import { beforeEach, describe, expect, it, vi } from "vitest";

/** Cancellation contract of the 3PGS snapshot loader. Queries, limits and filters are pinned elsewhere; this only proves
 *  that the signal reaches every read and that an abandoned read never starts the dependent GRN stage. */

const h = vi.hoisted(() => ({
  relations: [] as string[],
  signalsSeen: 0,
  gate: null as null | Promise<void>,
}));

vi.mock("@/lib/dispatchGovernedRpc", () => {
  const builder = (relation: string) => {
    h.relations.push(relation);
    const rows = relation === "b2b_inventory_receipts" ? [{ id: "r1", receipt_number: "R-1", destination_store_code: "3PGS", status: "received", created_at: "2026-11-29T00:00:00Z" }] : [];
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order", "limit"]) c[m] = () => c;
    c.abortSignal = () => {
      h.signalsSeen += 1;
      return c;
    };
    c.then = (resolve: (v: unknown) => unknown) => Promise.resolve(h.gate).then(() => ({ data: rows, error: null })).then(resolve);
    return c;
  };
  return { dispatchDb: { from: (relation: string) => builder(relation) }, dispatchGovernedRpc: {} };
});

import { loadThreePgsCommandCentreSnapshot, loadThreePgsCommandCentreSnapshotSafe } from "../threePgsSnapshotLoader";

beforeEach(() => {
  h.relations = [];
  h.signalsSeen = 0;
  h.gate = null;
});

describe("loadThreePgsCommandCentreSnapshot cancellation", () => {
  it("without a signal behaves exactly as before: five reads, then the GRN stage", async () => {
    await loadThreePgsCommandCentreSnapshot();
    expect(h.relations).toEqual([
      "inventory_stock_balances",
      "b2b_3pgs_pending_demand_priority",
      "b2b_procurement_requirements",
      "b2b_assembly_3pgs_requirements",
      "b2b_inventory_receipts",
      "b2b_inventory_grns",
    ]);
    expect(h.signalsSeen).toBe(0);
  });

  it("passes the signal to all five reads and the GRN read", async () => {
    await loadThreePgsCommandCentreSnapshot(new AbortController().signal);
    expect(h.signalsSeen).toBe(6);
  });

  it("an already-aborted signal starts no read at all", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(loadThreePgsCommandCentreSnapshot(controller.signal)).rejects.toThrow(/cancelled/);
    expect(h.relations).toEqual([]);
  });

  it("aborting while the first stage is in flight prevents the GRN stage even if the stage later succeeds", async () => {
    let release: () => void = () => {};
    h.gate = new Promise<void>((resolve) => { release = resolve; });
    const controller = new AbortController();
    const pending = loadThreePgsCommandCentreSnapshot(controller.signal);
    controller.abort();
    release(); // the transport ignored the abort and returned successfully
    await expect(pending).rejects.toThrow(/cancelled/);
    expect(h.relations).not.toContain("b2b_inventory_grns");
  });

  it("the Safe wrapper reports a cancelled read as an error result, never as data", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await loadThreePgsCommandCentreSnapshotSafe(controller.signal);
    expect(result.snapshot).toBeNull();
    expect(result.error).toMatch(/cancelled/);
  });
});
