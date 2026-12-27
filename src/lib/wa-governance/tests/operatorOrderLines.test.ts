import { describe, expect, it } from "vitest";
import type { ExtractedDraftOrder } from "@/lib/wa-governance/draftOrderExtractionTypes";
import { orderDraftErrorText, validOperatorQuantity, withOperatorLines, withSavedLines } from "@/lib/wa-governance/operatorOrderLines";
import { extractDraftOrderFromResolution } from "@/lib/wa-governance/draftOrderExtraction";
import type { ProductResolutionResult } from "@/lib/wa-governance/productResolutionTypes";
import type { QuantityResolutionResult } from "@/lib/wa-governance/quantityResolutionTypes";

const midya = { productId: "p-midya", productName: "Classic Pistachio Midya", sku: "MID", confidence: 98, reasons: ["name"] };
const quantity = (productHint: string | null, rawQuantity: number, rawUnit: string) => ({
  productHint, rawQuantity, rawUnit, normalizedQuantity: rawQuantity, normalizedUnit: rawUnit, conversionStatus: "resolved",
  conversionSource: "catalogue", confidence: 95, band: "auto_highlight", reasons: [],
});

function read(...quantities: ReturnType<typeof quantity>[]): ExtractedDraftOrder {
  return extractDraftOrderFromResolution({
    packetId: "packet-1",
    extractionRequestKey: "key-1",
    sourceText: "order",
    client: null,
    senderIdentity: null,
    product: { bestMatch: midya, candidateProducts: [midya], band: "auto_highlight" } as unknown as ProductResolutionResult,
    quantity: { quantities, band: "auto_highlight" } as unknown as QuantityResolutionResult,
  });
}
const almond = { productId: "p-almond", productName: "Salted Almond", sku: "ALM", quantity: 12, unit: "packs" };

describe("order lines read from a message", () => {
  it("never puts the best match on a line that names something else", () => {
    const draft = read(quantity("Pistachio", 3, "kg"), quantity("Almond", 12, "packs"));
    expect(draft.lineItems.map((line) => line.productId)).toEqual(["p-midya", null]);
  });

  it("still uses the best match when the message has a single quantity", () => {
    expect(read(quantity("midia", 3, "kg")).lineItems[0].productId).toBe("p-midya");
  });

  it("marks an address and payment terms that are not in the message as pending, not as a blocker", () => {
    const status = Object.fromEntries(read(quantity(null, 3, "kg")).readiness.dimensions.map((d) => [d.dimension, d.status]));
    expect(status).toMatchObject({ address: "pending", payment_terms: "pending", client: "missing" });
  });
});

describe("lines added by staff", () => {
  it("follow the lines that were read, without changing them", () => {
    const draft = read(quantity("Pistachio", 3, "kg"));
    const next = withOperatorLines(draft, [almond]);
    expect(next.lineItems.map((line) => [line.lineIndex, line.productId, line.normalizedQuantity])).toEqual([
      [0, "p-midya", 3],
      [1, "p-almond", 12],
    ]);
    expect(withOperatorLines(draft, [])).toBe(draft);
  });

  it("come back from the saved draft when the conversation is opened again", () => {
    const draft = read(quantity("Pistachio", 3, "kg"));
    const saved = withOperatorLines(draft, [almond]).lineItems.map((line) => ({ line_index: line.lineIndex, ai_line_snapshot: line }));
    expect(withSavedLines(draft, saved).lineItems.map((line) => line.productId)).toEqual(["p-midya", "p-almond"]);
    expect(withSavedLines(draft, saved.slice(0, 1))).toBe(draft);
  });

  it("need a quantity above zero", () => {
    expect(validOperatorQuantity("2.5")).toBe(2.5);
    for (const raw of ["", " ", "0", "-1", "abc"]) expect(validOperatorQuantity(raw)).toBeNull();
  });

  it("names the product that has no approved price when an approval is refused", () => {
    const id = "255212ee-e692-4923-8fb7-5a72ace9cead";
    const { lineItems } = withOperatorLines(read(quantity("Pistachio", 3, "kg")), [{ ...almond, productId: id }]);
    expect(orderDraftErrorText(`PRODUCT_UNAVAILABLE: product ${id} is not commercially available`, lineItems)).toContain("Salted Almond");
    expect(orderDraftErrorText("DRAFT_NOT_READY", lineItems)).toBe("DRAFT_NOT_READY");
  });
});
