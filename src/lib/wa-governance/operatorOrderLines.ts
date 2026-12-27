import type { DraftOrderLineItem, DraftOrderReadinessDimension, ExtractedDraftOrder } from "./draftOrderExtractionTypes";

/** Units the quantity reader also ends up with, so a typed line and a read line mean the same thing. */
export const OPERATOR_LINE_UNITS = [
  { value: "kg", label: "kg" },
  { value: "packs", label: "packs (jar, box, tray)" },
  { value: "pcs", label: "pieces" },
] as const;

export type OperatorOrderLine = { productId: string; productName: string; sku: string | null; quantity: number; unit: string };

export function validOperatorQuantity(raw: string): number | null {
  const value = Number(raw);
  return raw.trim() !== "" && Number.isFinite(value) && value > 0 ? value : null;
}

function toLineItem(line: OperatorOrderLine, lineIndex: number): DraftOrderLineItem {
  return {
    lineIndex,
    productId: line.productId,
    productName: line.productName,
    sku: line.sku,
    rawQuantity: line.quantity,
    rawUnit: line.unit,
    normalizedQuantity: line.quantity,
    normalizedUnit: line.unit,
    productConfidence: 100,
    quantityConfidence: 100,
    productBand: "auto_highlight",
    quantityBand: "auto_highlight",
    originalTextSpan: null,
    conversionExplanation: null,
    resolutionReasons: ["Added by staff"],
  };
}

function extend(draft: ExtractedDraftOrder, extra: DraftOrderLineItem[]): ExtractedDraftOrder {
  if (extra.length === 0) return draft;
  const staffed = (dimension: DraftOrderReadinessDimension): DraftOrderReadinessDimension =>
    dimension.status === "missing" && (dimension.dimension === "product" || dimension.dimension === "quantity")
      ? { ...dimension, score: 100, status: "ready", explanation: "Entered by staff." }
      : dimension;
  const dimensions = draft.readiness.dimensions.map(staffed);
  const overallScore = dimensions.length
    ? Math.round(dimensions.reduce((sum, dimension) => sum + dimension.score, 0) / dimensions.length)
    : draft.readiness.overallScore;
  return { ...draft, lineItems: [...draft.lineItems, ...extra], readiness: { overallScore, dimensions } };
}

/** Products staff add by hand to what the reader found. The order draft is saved with all of them. */
export function withOperatorLines(draft: ExtractedDraftOrder, lines: readonly OperatorOrderLine[]): ExtractedDraftOrder {
  const next = draft.lineItems.reduce((max, line) => Math.max(max, line.lineIndex + 1), 0);
  return extend(draft, lines.map((line, offset) => toLineItem(line, next + offset)));
}

/**
 * The reader runs again whenever a conversation is opened and knows nothing of the lines staff added before saving.
 * Those live on the saved draft; without them a later save would describe a shorter order than the one on file.
 */
export function withSavedLines(
  draft: ExtractedDraftOrder,
  saved: readonly { line_index: number; ai_line_snapshot: unknown }[],
): ExtractedDraftOrder {
  const known = new Set(draft.lineItems.map((line) => line.lineIndex));
  const extra = saved
    .filter((line) => !known.has(line.line_index))
    .map((line) => line.ai_line_snapshot as DraftOrderLineItem | null)
    .filter((line): line is DraftOrderLineItem => Boolean(line?.productName) && typeof line?.lineIndex === "number");
  return extend(draft, extra);
}

/** Core names an unsellable product by id. Say which product it is and what is missing. Other messages stay as they are. */
export function orderDraftErrorText(message: string, lines: readonly DraftOrderLineItem[]): string {
  if (message.startsWith("WA3_COMMERCIAL_DIMENSIONS_UNRESOLVED")) {
    return "The customer, products, quantities, packs or minimums are not confirmed yet. No order was created.";
  }
  if (message.startsWith("WA3_DRAFT_LINK_CONFLICT")) {
    return "Another draft for this message is still open. Refresh to see it.";
  }
  const productId = /^PRODUCT_UNAVAILABLE: product ([0-9a-f-]{36})/i.exec(message)?.[1];
  if (!productId) return message || "This did not work. Try again.";
  const name = lines.find((line) => line.productId === productId)?.productName ?? "One product";
  return `${name} cannot be sold to this customer yet. It needs an approved buyer price. No order was created.`;
}
