import { describe, expect, it } from "vitest";
import type { ApprovedAliasCatalog, IntelligenceProductRow } from "@/lib/product-intelligence/types";
import { matchOrderLine } from "./orderLineMatch";

const product = (id: string, name: string, aliases: string[] = []): IntelligenceProductRow => ({
  id, name, sku: `SKU-${id}`, pack_size: null, net_weight_grams: null, uom: null,
  category: null, sub_category: null, approved_aliases: aliases,
});

const catalog = (products: IntelligenceProductRow[], complete = true): ApprovedAliasCatalog => ({
  products, aliases: [], loaded_at: "", product_count: products.length, alias_count: 0, catalog_complete: complete,
});

const list = catalog([
  product("1", "Cherry Dragees"),
  product("2", "Almond Dragees"),
  product("3", "Milk Chocolate Almond Dragees"),
]);

describe("matchOrderLine", () => {
  it("matches a product named inside the customer's wording", () => {
    expect(matchOrderLine(list, "Rm Cherry Dragees")).toEqual({ kind: "matched", name: "Cherry Dragees", sku: "SKU-1" });
  });

  it("prefers the whole name over a shorter one inside it", () => {
    expect(matchOrderLine(list, "milk chocolate almond  dragees")).toMatchObject({ kind: "matched", sku: "SKU-3" });
  });

  it("does not match on a shared word such as dragees", () => {
    expect(matchOrderLine(list, "Rm Vanilla Dragees")).toEqual({ kind: "none" });
    expect(matchOrderLine(list, "Rozello empty boxes")).toEqual({ kind: "none" });
  });

  it("asks staff to choose when two products fit", () => {
    const match = matchOrderLine(list, "Rm Milk Chocolate Almond Dragees");
    expect(match.kind).toBe("choose");
  });

  it("says nothing about a partly read product list", () => {
    expect(matchOrderLine(catalog([product("1", "Cherry Dragees")], false), "Vanilla")).toEqual({ kind: "unchecked" });
  });
});
