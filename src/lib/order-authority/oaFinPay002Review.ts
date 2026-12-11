// OA-FIN-PAY-002 candidate review projection; no speculative RPC or direct writes.
// All monetary data, receipt identity, bank match, custody and privileges must
// come from the canonical Core read model. This controls presentation only.
export type ReviewState = "declared" | "handed_over" | "deposited" | "awaiting_clearance" | "bank_matched" | "verified" | "dishonoured" | "returned";
export type ReceiptMode = "bank_transfer" | "branch_cash" | "in_hand_cash" | "cheque_dd";
export interface ReceiptReviewFacts {
  companyId: string; receiptId: string; mode: ReceiptMode; state: ReviewState;
  amountMinor: number; bankMatched: boolean; staffCustodyConfirmed: boolean;
  cashAggregateEligible: boolean; financeAuthorized: boolean; evidenceAvailable: boolean;
  requiresReversal: boolean;
}
const states: readonly ReviewState[] = ["declared","handed_over","deposited","awaiting_clearance","bank_matched","verified","dishonoured","returned"];
const modes: readonly ReceiptMode[] = ["bank_transfer","branch_cash","in_hand_cash","cheque_dd"];
function uuid(v: unknown): v is string { return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v); }
function isState(v: unknown): v is ReviewState { return states.some(s => s === v); }
function isMode(v: unknown): v is ReceiptMode { return modes.some(s => s === v); }
export function readReceiptReviewFacts(value: unknown, scope: {companyId:string;receiptId:string}): ReceiptReviewFacts | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string,unknown>;
  if (row.contract !== "OA-FIN-PAY-002" || row.currency !== "INR"
      || !uuid(row.company_id) || row.company_id !== scope.companyId || !uuid(row.receipt_id) || row.receipt_id !== scope.receiptId
      || !isMode(row.mode) || !isState(row.state) || typeof row.amount_minor !== "number" || !Number.isSafeInteger(row.amount_minor) || row.amount_minor <= 0
      || typeof row.bank_matched !== "boolean" || typeof row.staff_custody_confirmed !== "boolean"
      || typeof row.cash_aggregate_eligible !== "boolean" || typeof row.finance_authorized !== "boolean"
      || typeof row.evidence_available !== "boolean" || typeof row.requires_reversal !== "boolean") return null;
  return {companyId:row.company_id,receiptId:row.receipt_id,mode:row.mode,state:row.state,amountMinor:row.amount_minor,
    bankMatched:row.bank_matched,staffCustodyConfirmed:row.staff_custody_confirmed,cashAggregateEligible:row.cash_aggregate_eligible,
    financeAuthorized:row.finance_authorized,evidenceAvailable:row.evidence_available,requiresReversal:row.requires_reversal};
}
export function receiptReviewActions(facts: ReceiptReviewFacts | null) {
  if (!facts || !facts.financeAuthorized || !facts.evidenceAvailable) return {verify:false,reviewReversal:false};
  const cash = facts.mode === "branch_cash" || facts.mode === "in_hand_cash";
  const verifiedEvidence = facts.mode === "in_hand_cash" ? facts.staffCustodyConfirmed : facts.bankMatched;
  const reviewable = facts.mode === "in_hand_cash" ? facts.state === "handed_over" || facts.state === "bank_matched" : facts.state === "bank_matched";
  return {verify:reviewable && verifiedEvidence && (!cash || (facts.cashAggregateEligible && facts.amountMinor < 20_000_000)),
    reviewReversal:(facts.state === "dishonoured" || facts.state === "returned") && facts.requiresReversal && facts.bankMatched};
}
