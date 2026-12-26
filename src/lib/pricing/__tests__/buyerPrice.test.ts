import { describe, expect, it } from "vitest";
import { buyerPriceLabels, type ApprovedPriceRule } from "../buyerPrice";

const now = new Date("2026-12-26T20:00:00Z"); // already the 27th in India
const rule = (over: Partial<ApprovedPriceRule>): ApprovedPriceRule => ({
  product_id: "p", base_price: 100, calculated_price: null, uom: "kg", gst_rate: 5, tax_inclusive: false,
  valid_from: null, valid_until: null, approved_at: "2026-12-01", ...over,
});
const label = (...rules: ApprovedPriceRule[]) => buyerPriceLabels(rules, now).get("p");

describe("buyerPriceLabels", () => {
  it("shows price, unit and tax", () => {
    expect(label(rule({}))).toBe("₹100 / kg, + 5% GST");
    expect(label(rule({ calculated_price: 1200, tax_inclusive: true }))).toBe("₹1,200 / kg, incl. 5% GST");
    expect(label(rule({ gst_rate: null }))).toBe("₹100 / kg, GST missing");
  });
  it("takes the newest rule valid today in India", () => {
    expect(label(rule({ valid_from: "2026-12-27", base_price: 120 }), rule({}))).toContain("₹120");
    expect(label(rule({ valid_from: "2026-12-28", base_price: 130 }), rule({}))).toContain("₹100");
    expect(label(rule({ approved_at: "2026-12-02", base_price: 110 }), rule({}))).toContain("₹110");
  });
  it("has no price when every rule is zero or expired", () => {
    expect(label(rule({ base_price: 0 }), rule({ valid_until: "2026-12-26" }))).toBeUndefined();
  });
});
