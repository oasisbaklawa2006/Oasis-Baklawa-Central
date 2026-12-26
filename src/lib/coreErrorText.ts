/**
 * Core refuses with machine codes ("ORDER_PAYMENT_AAL2_REQUIRED"). Staff need to
 * know what to do next, so map the refusals they can act on to plain sentences.
 */
const RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/AAL2|STEP_UP/i, "This needs your authenticator code. Open Authenticator security, enter the code, then try again."],
  [/finance authority required|FINANCE_AUTHORITY_REQUIRED|FINANCE_ACTOR/i, "Only the finance team can do this."],
  [/sales or operations authority required/i, "Only sales or operations can confirm an order."],
  [/packing or operations authority required/i, "Only packing or operations can do this."],
  [/declaring source actor cannot/i, "The person who handed the goods over can't also receive them. Ask someone else in dispatch."],
  [/ORDER_PAYMENT_REFERENCE_CONFLICT|DUPLICATE_REFERENCE|VERIFIED_REFERENCE_CONFLICT/i, "This bank reference has already been used for another payment."],
  [/ORDER_PAYMENT_PROOF_CONFLICT/i, "This receipt is already attached to another payment."],
  [/STALE|VERSION_CONFLICT/i, "This record changed while you were working. Refresh and try again."],
  [/FINANCE_OPERATIONS_CLEARANCE_NOT_FUNDED/i, "The advance is not covered yet."],
  [/finance_operations_clearance_required|FINANCE_OPERATIONS_CLEARANCE_REQUIRED/i, "Finance has not released this order yet."],
  [/ORDER_ITEM_NO_ACCEPTED_STOCK|ORDER_ITEM_NO_PACKABLE/i, "Ready Goods has not accepted this item from the factory yet."],
  [/ORDER_ITEM_USE_3PGS_COMPLETION/i, "This is a bought-in item. Complete it from the 3PGS store."],
  [/B2B_DISPATCH_READY_(FINANCE_CLEARANCE|FINAL_INVOICE)_REQUIRED/i, "Finance has not cleared this shipment yet: the final invoice and dispatch clearance come first."],
  [/B2B_DISPATCH_READY_FINAL_DPL_REQUIRED/i, "This carton is not on the packing list that Finance invoiced."],
  [/B2B_DISPATCH_READY_EWAY_REQUIRED/i, "The e-way bill is missing or has expired. Finance adds it."],
  [/ORDER_ITEM_NO_PRODUCTION_EVIDENCE/i, "The factory has not finished this item yet."],
  [/NOT_AUTHENTICATED|JWT expired/i, "Your sign-in has expired. Sign in again."],
  [/NOT_AUTHORIZED|Not authorised|NOT_AUTHORISED|ACTOR_NOT_AUTH/i, "Your role can't do this."],
  [/Failed to fetch|NetworkError|Load failed/i, "No connection. Check the internet and try again."],
];

export function coreErrorText(error: unknown, fallback = "That did not work. Try again."): string {
  const raw = typeof error === "string" ? error : (error as { message?: unknown } | null | undefined)?.message;
  const message = typeof raw === "string" ? raw : "";
  if (!message) return fallback;
  for (const [pattern, sentence] of RULES) if (pattern.test(message)) return sentence;
  // An unmapped machine code helps nobody; keep it only so support can trace it.
  return /^[A-Z0-9_]{8,}(:|$)/.test(message) ? `${fallback} (${message.split(":")[0]})` : message;
}
