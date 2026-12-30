import { resolveProductIntelligence } from "@/lib/product-intelligence/resolveProductIntelligence";
import type { ApprovedAliasCatalog } from "@/lib/product-intelligence/types";

/**
 * Matches one item the AI read to the live product list. Read-only: nothing is
 * saved and no order is made from it.
 */
export type OrderLineMatch =
  | { kind: "matched"; name: string; sku: string | null }
  | { kind: "choose"; names: string[] }
  | { kind: "none" }
  | { kind: "unchecked" };

/** Below this the resolver has only a shared word such as "dragees" to go on. */
const POSSIBLE_CONFIDENCE = 70;

const label = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

export function matchOrderLine(catalog: ApprovedAliasCatalog, productName: string): OrderLineMatch {
  const wanted = label(productName);
  if (!wanted) return { kind: "none" };

  // The whole name, word for word, beats shorter product names found inside it.
  const exact = catalog.products.filter((product) => label(product.name) === wanted);
  if (exact.length === 1) return { kind: "matched", name: exact[0].name.trim(), sku: exact[0].sku || null };

  const result = resolveProductIntelligence(catalog, productName);
  const best = result.best_match;
  // A product list that was only partly read cannot show that nothing else fits.
  if (!catalog.catalog_complete) return { kind: "unchecked" };
  if (best && !result.clarification_required) {
    return { kind: "matched", name: best.productName.trim(), sku: best.sku };
  }
  const names = result.candidate_products
    .filter((candidate) => candidate.confidence >= POSSIBLE_CONFIDENCE)
    .slice(0, 3)
    .map((candidate) => candidate.productName.trim());
  return names.length > 0 ? { kind: "choose", names } : { kind: "none" };
}
