import { describe, expect, it } from "vitest";
import { needsAttention, type HeadJob } from "../attention";

const job = (id: string, status: string, produced = 0): HeadJob => ({ id, status, produced_qty: produced, product: { name: id } });

describe("needsAttention", () => {
  it("lists stoppages first, then problems, new jobs and goods not yet with Ready Goods", () => {
    const groups = needsAttention(
      [job("a", "pending"), job("b", "paused"), job("c", "completed", 5), job("d", "completed", 0)],
      [{ job_id: "b", reason: "machine_breakdown", comment: "Oven" }],
      [{ job_id: "a", issue_type: "material_shortage", comment: null }],
      [{ id: "t", quantity: 3, batch_number: "OAS-AR-1", job: null }],
    );
    expect(groups.map((g) => g.title)).toEqual(["Stopped", "Open problems", "Waiting to be accepted", "Not sent to Ready Goods", "Ready Goods has not accepted"]);
    expect(groups[0].items[0].detail).toBe("machine breakdown: Oven");
    expect(groups[3].items.map((i) => i.title)).toEqual(["c"]);
    expect(groups[4].items[0].detail).toBe("3 sent in batch OAS-AR-1, not yet accepted");
  });

  it("is empty when nothing is waiting", () => {
    expect(needsAttention([job("a", "in_production")], [], [], [])).toEqual([]);
  });
});
