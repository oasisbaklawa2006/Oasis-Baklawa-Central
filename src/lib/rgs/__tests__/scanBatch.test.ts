import { describe, expect, it } from "vitest";
import { transfersForBatch } from "../scanBatch";

describe("transfersForBatch", () => {
  const rows = [
    { id: 1, batch_number: "OAS-AR-1", status: "in_transit" },
    { id: 2, batch_number: "OAS-AR-1", status: "accepted" },
    { id: 3, batch_number: null, status: "received" },
  ];

  it("finds only what is still waiting, whatever the scanner's case", () => {
    expect(transfersForBatch(rows, " oas-ar-1\n").map((r) => r.id)).toEqual([1]);
  });

  it("matches nothing for an empty scan", () => {
    expect(transfersForBatch(rows, "  ")).toEqual([]);
  });
});
