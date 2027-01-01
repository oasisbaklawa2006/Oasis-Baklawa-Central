import { describe, expect, it } from "vitest";
import { groupBoms, rollUp, type BomLine } from "@/lib/boms/boms";

const line = (id: string, product: string, component: string | null, name: string | null, qty: number, store: string | null = null): BomLine => ({
  id, product_id: product, component_product_id: component, component_name: name, quantity_per_unit: qty, source_department: store, source_store_code: null,
});
const products = new Map([
  ["p1", { name: "Gift box", sku: "GB-1" }],
  ["p2", { name: "Hamper", sku: "HM-1" }],
  ["c1", { name: "Ribbon", sku: "RB-1" }],
]);

describe("bill of materials", () => {
  const boms = groupBoms([
    line("1", "p2", "c1", null, 2, "third_party_goods_store"),
    line("2", "p1", "c1", "old ribbon name", 1, "third_party_goods_store"),
    line("3", "p1", null, "Tissue", 0.5),
  ], products);

  it("groups lines under their product, sorted by product name, naming parts from the catalogue", () => {
    expect(boms.map((bom) => bom.name)).toEqual(["Gift box", "Hamper"]);
    expect(boms[0].parts.map((part) => part.name)).toEqual(["Ribbon", "Tissue"]);
    expect(boms[0].parts[0].store).toBe("3PGS");
    expect(boms[0].parts[1].store).toBe("Not set");
  });

  it("totals each part over the quantities entered, and ignores blank or invalid ones", () => {
    expect(rollUp(boms, { p1: "10", p2: "3" }).map((part) => [part.name, part.quantity])).toEqual([["Ribbon", 16], ["Tissue", 5]]);
    expect(rollUp(boms, { p1: "-1", p2: "" })).toEqual([]);
  });
});
