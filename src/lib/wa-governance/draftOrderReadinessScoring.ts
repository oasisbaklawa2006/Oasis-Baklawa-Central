import type { ClientResolutionResult } from "./clientResolutionTypes";
import type { ProductResolutionResult } from "./productResolutionTypes";
import type { QuantityResolutionResult } from "./quantityResolutionTypes";
import {
  extractAddressPaymentTextSignals,
  type AddressPaymentTextSignals,
} from "./draftOrderTextSignals";
import type {
  DraftOrderReadinessDimension,
  DraftOrderReadinessSnapshot,
} from "./draftOrderExtractionTypes";

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function bandToBaseScore(band: string | null | undefined): number {
  switch (band) {
    case "auto_highlight":
      return 92;
    case "suggested":
      return 72;
    case "needs_clarification":
      return 42;
    default:
      return 0;
  }
}

function dimensionStatus(score: number): DraftOrderReadinessDimension["status"] {
  if (score >= 75) return "ready";
  if (score >= 40) return "partial";
  return "missing";
}

export function scoreClientReadiness(client: ClientResolutionResult | null): DraftOrderReadinessDimension {
  if (!client?.bestMatch) {
    return {
      dimension: "client",
      score: 0,
      status: "missing",
      explanation: "No customer matched. Verify the customer first.",
    };
  }
  const score = clampScore(client.bestMatch.confidence);
  return {
    dimension: "client",
    score,
    status: dimensionStatus(score),
    explanation: `Best match ${client.bestMatch.companyName}, ${client.bestMatch.confidence}% sure.`,
  };
}

export function scoreProductReadiness(product: ProductResolutionResult | null): DraftOrderReadinessDimension {
  if (!product?.bestMatch) {
    return {
      dimension: "product",
      score: 0,
      status: "missing",
      explanation: "No product matched. Add it below or ask the customer.",
    };
  }
  const score = clampScore(product.bestMatch.confidence);
  return {
    dimension: "product",
    score,
    status: dimensionStatus(score),
    explanation: `Best match ${product.bestMatch.productName}, ${product.bestMatch.confidence}% sure.`,
  };
}

export function scoreQuantityReadiness(
  quantity: QuantityResolutionResult | null,
): DraftOrderReadinessDimension {
  if (!quantity?.quantities.length) {
    return {
      dimension: "quantity",
      score: 0,
      status: "missing",
      explanation: "No quantity in the message.",
    };
  }
  const best = quantity.quantities.reduce((a, b) => (b.confidence > a.confidence ? b : a));
  const score = clampScore(Math.max(bandToBaseScore(quantity.band), best.confidence));
  const unitLabel = best.normalizedUnit ?? best.rawUnit ?? "unit";
  const qtyLabel = best.normalizedQuantity ?? best.rawQuantity;
  return {
    dimension: "quantity",
    score,
    status: dimensionStatus(score),
    explanation: `${qtyLabel} ${unitLabel}, ${best.confidence}% sure.`,
  };
}

/**
 * Customers rarely write their address or payment terms in an order. When they do not, the detail is "pending": an
 * authorised approver may still record the order, and Core opens a task for Dispatch or Finance to complete it.
 */
export function scoreAddressReadiness(signals: AddressPaymentTextSignals): DraftOrderReadinessDimension {
  let score = 0;
  const parts: string[] = [];
  if (signals.hasPincode) {
    score += 45;
    parts.push("pincode detected");
  }
  if (signals.hasAddressKeyword) {
    score += 30;
    parts.push("address keyword");
  }
  if (signals.hasCityToken) {
    score += 25;
    parts.push("city token");
  }
  score = clampScore(score);
  return {
    dimension: "address",
    score,
    status: score > 0 ? dimensionStatus(score) : "pending",
    explanation:
      score > 0
        ? `Message text signals: ${parts.join(", ")}.${signals.addressSnippet ? ` Snippet: "${signals.addressSnippet.slice(0, 80)}…"` : ""}`
        : "Not in the message. Dispatch gets a task to confirm it.",
  };
}

export function scorePaymentTermsReadiness(signals: AddressPaymentTextSignals): DraftOrderReadinessDimension {
  let score = 0;
  const parts: string[] = [];
  if (signals.hasPaymentTermsKeyword) {
    score += 50;
    parts.push("payment terms keyword");
  }
  if (signals.hasAdvanceKeyword) {
    score += 30;
    parts.push("advance terms");
  }
  if (signals.hasCreditKeyword) {
    score += 25;
    parts.push("credit terms");
  }
  score = clampScore(score);
  return {
    dimension: "payment_terms",
    score,
    status: score > 0 ? dimensionStatus(score) : "pending",
    explanation:
      score > 0
        ? `Message text signals: ${parts.join(", ")}.${signals.paymentTermsSnippet ? ` Detected: "${signals.paymentTermsSnippet}"` : ""}`
        : "Not in the message. Finance gets a task to confirm it.",
  };
}

export function computeDraftOrderReadiness(args: {
  client: ClientResolutionResult | null;
  product: ProductResolutionResult | null;
  quantity: QuantityResolutionResult | null;
  combinedText: string;
}): DraftOrderReadinessSnapshot {
  const signals = extractAddressPaymentTextSignals(args.combinedText);
  const dimensions: DraftOrderReadinessDimension[] = [
    scoreClientReadiness(args.client),
    scoreProductReadiness(args.product),
    scoreQuantityReadiness(args.quantity),
    scoreAddressReadiness(signals),
    scorePaymentTermsReadiness(signals),
  ];
  const overallScore = clampScore(
    dimensions.reduce((sum, dimension) => sum + dimension.score, 0) / dimensions.length,
  );
  return { overallScore, dimensions };
}
