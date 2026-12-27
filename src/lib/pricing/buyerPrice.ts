export interface ApprovedPriceRule {
  product_id: string;
  base_price: number | null;
  calculated_price: number | null;
  uom: string | null;
  gst_rate: number | null;
  tax_inclusive: boolean | null;
  valid_from: string | null;
  valid_until: string | null;
  approved_at: string | null;
}

const indiaDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });

/**
 * The price a buyer is charged per product, chosen as Core's buyer_product_prices_v1 does: the newest approved B2B rule
 * that is above zero and valid today in India. A rule without GST shows as unavailable in the buyer app.
 */
export function buyerPriceLabels(rules: readonly ApprovedPriceRule[], now = new Date()): Map<string, string> {
  const today = indiaDay.format(now);
  const latest = new Map<string, ApprovedPriceRule>();
  const newer = (a: ApprovedPriceRule, b: ApprovedPriceRule) =>
    (a.valid_from ?? "").localeCompare(b.valid_from ?? "") || (a.approved_at ?? "").localeCompare(b.approved_at ?? "");
  for (const rule of rules) {
    const price = Number(rule.calculated_price ?? rule.base_price);
    if (!(price > 0) || (rule.valid_from && rule.valid_from > today) || (rule.valid_until && rule.valid_until < today)) continue;
    const current = latest.get(rule.product_id);
    if (!current || newer(rule, current) > 0) latest.set(rule.product_id, rule);
  }
  return new Map([...latest].map(([id, rule]) => {
    const price = `₹${Number(rule.calculated_price ?? rule.base_price).toLocaleString("en-IN")}${rule.uom ? ` / ${rule.uom}` : ""}`;
    const gst = rule.gst_rate === null ? "GST missing" : rule.tax_inclusive ? `incl. ${rule.gst_rate}% GST` : `+ ${rule.gst_rate}% GST`;
    return [id, `${price}, ${gst}`];
  }));
}
