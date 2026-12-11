// Typed Finance action clients for OA-FIN-PAY-002 (Core #686). Every call goes through a governed Core RPC; nothing
// here writes tables, computes money, or infers success. Responses are validated against the exact Core contract and
// a response that does not confirm the requested outcome is an error, never a success. Mutating RPCs are ungranted in
// environments that have not activated them: that surfaces as FinanceActionHeldError, not as a failure of the request.
import { supabase } from "@/integrations/supabase/client";
import { call, minor, object, uuid, type RpcClient } from "./oaFinPay002Client";

const client = supabase as unknown as RpcClient;
const KEY = /^[A-Za-z0-9._-]{16,128}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (v: unknown, max: number) => typeof v === "string" && v.trim().length > 0 && v.trim().length <= max;
const need = (ok: boolean, what = "Complete governed evidence required") => { if (!ok) throw new Error(what); };
const flag = (v: unknown): boolean => { if (typeof v !== "boolean") throw new Error("Invalid Core response"); return v; };
const stamp = (v: unknown): string => { if (typeof v !== "string" || !Number.isFinite(Date.parse(v))) throw new Error("Invalid Core timestamp"); return v; };
function rows(value: unknown, what: string): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error(`Invalid ${what}`);
  return value.map(object);
}
function unique(ids: string[], what: string) { if (new Set(ids).size !== ids.length) throw new Error(`Duplicate ${what}`); }

// ---------------------------------------------------------------- Verified beneficiaries
export type BeneficiaryState = "pending" | "verified" | "rejected" | "revoked";
export type BeneficiaryRow = { id: string; holder: string; bank: string; ifsc: string; last4: string; proofReference: string; state: BeneficiaryState; submittedAt: string; decidedAt: string | null };
const BENEFICIARY_STATES: readonly string[] = ["pending", "verified", "rejected", "revoked"];
export async function listBeneficiaries(companyId: string, rpc: RpcClient = client): Promise<BeneficiaryRow[]> {
  need(uuid(companyId), "Valid company required");
  const list = rows(await call(rpc, "list_company_beneficiaries_finance_v1", { p_company_id: companyId }), "beneficiary list");
  unique(list.map(r => String(r.beneficiary_id)), "beneficiary");
  return list.map(r => {
    if (!uuid(r.beneficiary_id) || typeof r.account_holder_name !== "string" || typeof r.bank_name !== "string" || typeof r.ifsc !== "string"
      || typeof r.account_last4 !== "string" || !/^\d{4}$/.test(r.account_last4) || typeof r.proof_reference !== "string"
      || typeof r.state !== "string" || !BENEFICIARY_STATES.includes(r.state)) throw new Error("Invalid beneficiary record");
    return { id: r.beneficiary_id, holder: r.account_holder_name, bank: r.bank_name, ifsc: r.ifsc, last4: r.account_last4, proofReference: r.proof_reference,
      state: r.state as BeneficiaryState, submittedAt: stamp(r.submitted_at), decidedAt: r.decided_at == null ? null : stamp(r.decided_at) };
  });
}
const BENEFICIARY_NEXT: Record<"verify" | "reject" | "revoke", BeneficiaryState> = { verify: "verified", reject: "rejected", revoke: "revoked" };
export async function decideBeneficiary(i: { beneficiaryId: string; action: "verify" | "reject" | "revoke"; reason: string; evidenceReference: string; eventKey: string }, rpc: RpcClient = client) {
  need(uuid(i.beneficiaryId) && text(i.reason, 512) && text(i.evidenceReference, 256) && KEY.test(i.eventKey) && i.action in BENEFICIARY_NEXT);
  const r = object(await call(rpc, "decide_company_beneficiary_v1", { p_beneficiary_id: i.beneficiaryId, p_action: i.action, p_reason: i.reason.trim(), p_evidence_reference: i.evidenceReference.trim(), p_event_key: i.eventKey }));
  if (r.beneficiary_id !== i.beneficiaryId || r.state !== BENEFICIARY_NEXT[i.action]) throw new Error("Core did not confirm the beneficiary decision");
  return { state: BENEFICIARY_NEXT[i.action], alreadyApplied: flag(r.already_applied) };
}

// ---------------------------------------------------------------- Wallet withdrawals
export type WithdrawalAction = "reserve" | "reject" | "authorize_payout" | "confirm_paid" | "confirm_failed" | "cancel";
const WITHDRAWAL_NEXT: Record<WithdrawalAction, string> = { reserve: "reserved", reject: "rejected", authorize_payout: "payout_pending", confirm_paid: "paid", confirm_failed: "payout_failed", cancel: "cancelled" };
export async function decideWithdrawal(i: { requestId: string; action: WithdrawalAction; reason: string; evidenceReference: string; eventKey: string; bankReference?: string }, rpc: RpcClient = client) {
  need(uuid(i.requestId) && i.action in WITHDRAWAL_NEXT && text(i.reason, 512) && text(i.evidenceReference, 256) && KEY.test(i.eventKey));
  const bank = i.bankReference?.trim();
  need(i.action === "confirm_paid" ? text(bank, 128) : bank === undefined || bank === "", "A bank reference is required only when confirming payment");
  const r = object(await call(rpc, "decide_wallet_withdrawal_v1", { p_request_id: i.requestId, p_action: i.action, p_reason: i.reason.trim(), p_evidence_reference: i.evidenceReference.trim(), p_event_key: i.eventKey, p_bank_reference: i.action === "confirm_paid" ? bank : null }));
  // A replay reports the request's current status, which may be later than this action's outcome.
  if (r.request_id !== i.requestId || typeof r.status !== "string") throw new Error("Core did not confirm the withdrawal decision");
  const alreadyApplied = flag(r.already_applied);
  if (!alreadyApplied && r.status !== WITHDRAWAL_NEXT[i.action]) throw new Error("Core did not confirm the withdrawal decision");
  return { status: r.status, alreadyApplied };
}

// ---------------------------------------------------------------- Receipts and variance
export type ReceiptRow = { id: string; bankReference: string; amountMinor: number; appliedMinor: number; walletCreditMinor: number; receivedOn: string; postedAt: string };
export async function listReceipts(companyId: string, rpc: RpcClient = client): Promise<ReceiptRow[]> {
  need(uuid(companyId), "Valid company required");
  const list = rows(await call(rpc, "list_finance_receipts_v1", { p_company_id: companyId }), "receipt list");
  unique(list.map(r => String(r.receipt_id)), "receipt");
  return list.map(r => {
    if (!uuid(r.receipt_id) || typeof r.bank_reference !== "string" || typeof r.received_on !== "string" || !DATE.test(r.received_on)) throw new Error("Invalid receipt record");
    const amountMinor = minor(r.amount_minor), appliedMinor = minor(r.applied_minor), walletCreditMinor = minor(r.wallet_credit_minor);
    if (amountMinor <= 0 || appliedMinor + walletCreditMinor !== amountMinor) throw new Error("Receipt does not reconcile");
    return { id: r.receipt_id, bankReference: r.bank_reference, amountMinor, appliedMinor, walletCreditMinor, receivedOn: r.received_on, postedAt: stamp(r.posted_at) };
  });
}
export type PostedReceipt = { receiptId: string; amountMinor: number; appliedMinor: number; walletCreditMinor: number; allocations: { invoiceId: string; allocatedMinor: number; basis: "selected" | "fifo" }[]; alreadyApplied: boolean };
export async function postReceipt(i: { companyId: string; bankReference: string; amountMinor: number; receivedOn: string; proofEvidenceReference: string; verificationEvidenceReference: string; selectedInvoiceIds: string[]; idempotencyKey: string }, rpc: RpcClient = client): Promise<PostedReceipt> {
  need(uuid(i.companyId) && text(i.bankReference, 64) && i.bankReference.trim().length >= 6 && Number.isSafeInteger(i.amountMinor) && i.amountMinor > 0
    && DATE.test(i.receivedOn) && text(i.proofEvidenceReference, 200) && text(i.verificationEvidenceReference, 240) && KEY.test(i.idempotencyKey)
    && i.selectedInvoiceIds.length <= 50 && i.selectedInvoiceIds.every(uuid) && new Set(i.selectedInvoiceIds).size === i.selectedInvoiceIds.length);
  const r = object(await call(rpc, "post_finance_receipt_v1", { p_company_id: i.companyId, p_bank_reference: i.bankReference.trim(), p_amount_minor: i.amountMinor, p_received_on: i.receivedOn,
    p_proof_evidence_reference: i.proofEvidenceReference.trim(), p_verification_evidence_reference: i.verificationEvidenceReference.trim(), p_selected_pi_ids: i.selectedInvoiceIds, p_idempotency_key: i.idempotencyKey }));
  const amountMinor = minor(r.amount_minor), appliedMinor = minor(r.applied_minor), walletCreditMinor = minor(r.wallet_credit_minor);
  const allocations = rows(r.allocations, "receipt allocations").map(a => {
    if (!uuid(a.proforma_invoice_id) || (a.basis !== "selected" && a.basis !== "fifo")) throw new Error("Invalid receipt allocation");
    return { invoiceId: a.proforma_invoice_id, allocatedMinor: minor(a.allocated_minor), basis: a.basis as "selected" | "fifo" };
  });
  // Value must be conserved and nothing may be refunded automatically.
  if (!uuid(r.receipt_id) || amountMinor !== i.amountMinor || appliedMinor + walletCreditMinor !== amountMinor || minor(r.auto_refund_minor) !== 0
    || allocations.reduce((s, a) => s + a.allocatedMinor, 0) !== appliedMinor) throw new Error("Core did not confirm a conserved receipt");
  return { receiptId: r.receipt_id, amountMinor, appliedMinor, walletCreditMinor, allocations, alreadyApplied: flag(r.already_applied) };
}
export async function creditInvoiceVariance(i: { finalInvoiceId: string; idempotencyKey: string }, rpc: RpcClient = client) {
  need(uuid(i.finalInvoiceId) && KEY.test(i.idempotencyKey));
  const r = object(await call(rpc, "credit_final_invoice_variance_v1", { p_final_invoice_id: i.finalInvoiceId, p_idempotency_key: i.idempotencyKey }));
  const walletCreditMinor = minor(r.wallet_credit_minor);
  if (r.final_invoice_id !== i.finalInvoiceId || walletCreditMinor <= 0 || minor(r.auto_refund_minor) !== 0) throw new Error("Core did not confirm the variance credit");
  return { walletCreditMinor, alreadyApplied: flag(r.already_applied) };
}

// ---------------------------------------------------------------- Offline collections: custody, cash, cheque and DD
export type OfflineState = "declared" | "custody_confirmed" | "posted" | "deposited" | "realized" | "dishonoured" | "dishonour_hold" | "cash_exception" | "rejected";
const OFFLINE_STATES: readonly string[] = ["declared", "custody_confirmed", "posted", "deposited", "realized", "dishonoured", "dishonour_hold", "cash_exception", "rejected"];
export type OfflineWorkflowRow = { declarationId: string; mode: "branch_cash" | "in_hand_cash" | "cheque_dd"; amountMinor: number; state: OfflineState; collectedByStaffId: string | null; receiptId: string | null; updatedAt: string };
export async function listOfflineWorkflow(companyId: string, rpc: RpcClient = client): Promise<OfflineWorkflowRow[]> {
  need(uuid(companyId), "Valid company required");
  const list = rows(await call(rpc, "list_offline_collection_workflow_v1", { p_company_id: companyId }), "offline workflow");
  unique(list.map(r => String(r.declaration_id)), "declaration");
  return list.map(r => {
    if (!uuid(r.declaration_id) || (r.mode !== "branch_cash" && r.mode !== "in_hand_cash" && r.mode !== "cheque_dd") || typeof r.state !== "string" || !OFFLINE_STATES.includes(r.state)
      || (r.collected_by_staff_id != null && !uuid(r.collected_by_staff_id)) || (r.receipt_id != null && !uuid(r.receipt_id))) throw new Error("Invalid offline workflow record");
    const amountMinor = minor(r.amount_minor);
    if (amountMinor <= 0) throw new Error("Invalid declared amount");
    return { declarationId: r.declaration_id, mode: r.mode, amountMinor, state: r.state as OfflineState, collectedByStaffId: (r.collected_by_staff_id as string | null) ?? null, receiptId: (r.receipt_id as string | null) ?? null, updatedAt: stamp(r.updated_at) };
  });
}
function confirmState(r: Record<string, unknown>, id: string, allowed: readonly OfflineState[]): OfflineState {
  if (r.declaration_id !== id || typeof r.state !== "string" || !(allowed as readonly string[]).includes(r.state)) throw new Error("Core did not confirm the offline collection decision");
  return r.state as OfflineState;
}
export async function confirmCustody(i: { declarationId: string; reason: string; evidenceReference: string; eventKey: string }, rpc: RpcClient = client) {
  need(uuid(i.declarationId) && text(i.reason, 512) && text(i.evidenceReference, 256) && KEY.test(i.eventKey));
  const r = object(await call(rpc, "confirm_offline_custody_v1", { p_declaration_id: i.declarationId, p_reason: i.reason.trim(), p_evidence_reference: i.evidenceReference.trim(), p_event_key: i.eventKey }));
  return { state: confirmState(r, i.declarationId, ["custody_confirmed"]) };
}
type CashExceptionReason = "OFFLINE_COLLECTION_EVENT_DETERMINATION_REQUIRED" | "OFFLINE_COLLECTION_DATE_VERIFICATION_REQUIRED" | "UNKNOWN_CORE_CASH_EXCEPTION" | null;
function cashExceptionReason(state: OfflineState, reason: unknown): CashExceptionReason {
  if (state !== "cash_exception" || reason == null) return null;
  switch (reason) {
    case "OFFLINE_COLLECTION_EVENT_DETERMINATION_REQUIRED":
    case "OFFLINE_COLLECTION_DATE_VERIFICATION_REQUIRED":
      return reason;
    default:
      return "UNKNOWN_CORE_CASH_EXCEPTION";
  }
}
export async function reviewCash(i: { declarationId: string; action: "verify" | "reject"; reason: string; evidenceReference: string; eventKey: string; payerIdentityKey?: string; eventRef?: string; noEvent?: boolean; bankDepositReference?: string }, rpc: RpcClient = client) {
  need(uuid(i.declarationId) && (i.action === "verify" || i.action === "reject") && text(i.reason, 512) && text(i.evidenceReference, 256) && KEY.test(i.eventKey));
  const payer = i.payerIdentityKey?.trim().toLowerCase();
  need(i.action === "reject" || (payer !== undefined && payer.length >= 6 && payer.length <= 128), "A legal payer identity key (6 to 128 characters) is required to verify cash");
  // Core's statutory event total is only authoritative when Finance says which it is: a linked event, or no event.
  const event = i.eventRef?.trim() || undefined;
  const deposit = i.bankDepositReference?.trim() || undefined;
  need(i.action === "reject" || (event !== undefined) !== (i.noEvent === true), "State either the linked event reference or that this cash belongs to no event");
  need(i.action === "reject" || (deposit !== undefined && deposit.length >= 6 && deposit.length <= 64), "A verified deposit or handover reference (6 to 64 characters) is required");
  const r = object(await call(rpc, "review_offline_cash_v1", { p_declaration_id: i.declarationId, p_action: i.action, p_reason: i.reason.trim(), p_evidence_reference: i.evidenceReference.trim(), p_event_key: i.eventKey,
    p_payer_identity_key: i.action === "verify" ? payer : null, p_event_ref: event ?? null,
    p_no_event_confirmed: i.action === "verify" && i.noEvent === true, p_bank_deposit_reference: i.action === "verify" ? deposit ?? null : null }));
  const state = confirmState(r, i.declarationId, i.action === "reject" ? ["rejected"] : ["posted", "cash_exception"]);
  // Core omits hold_reason for the statutory aggregate limit. An unfamiliar reason is never a threshold diagnosis.
  if (state === "cash_exception" && r.blocked !== true) throw new Error("Core did not confirm the cash exception");
  const holdReason = cashExceptionReason(state, r.hold_reason);
  return { state, blocked: state === "cash_exception", holdReason, receiptId: state === "posted" ? (uuid(r.receipt_id) ? r.receipt_id : (() => { throw new Error("Core did not return the posted receipt"); })()) : null };
}
export async function markChequeDeposited(i: { declarationId: string; evidenceReference: string; eventKey: string }, rpc: RpcClient = client) {
  need(uuid(i.declarationId) && text(i.evidenceReference, 256) && KEY.test(i.eventKey));
  const r = object(await call(rpc, "mark_offline_cheque_deposited_v1", { p_declaration_id: i.declarationId, p_evidence_reference: i.evidenceReference.trim(), p_event_key: i.eventKey }));
  return { state: confirmState(r, i.declarationId, ["deposited"]) };
}
export async function realizeCheque(i: { declarationId: string; bankReference: string; clearedOn: string; clearingEvidenceReference: string; eventKey: string }, rpc: RpcClient = client) {
  need(uuid(i.declarationId) && text(i.bankReference, 64) && i.bankReference.trim().length >= 6 && DATE.test(i.clearedOn) && text(i.clearingEvidenceReference, 240) && KEY.test(i.eventKey));
  const r = object(await call(rpc, "realize_offline_cheque_v1", { p_declaration_id: i.declarationId, p_bank_reference: i.bankReference.trim(), p_cleared_on: i.clearedOn, p_clearing_evidence_reference: i.clearingEvidenceReference.trim(), p_event_key: i.eventKey }));
  const state = confirmState(r, i.declarationId, ["realized"]);
  if (!uuid(r.receipt_id)) throw new Error("Core did not return the posted receipt");
  return { state, receiptId: r.receipt_id };
}
export type DishonourOutcome = { state: "dishonoured"; reversed: boolean; reversedAppliedMinor: number; reversedWalletMinor: number } | { state: "dishonour_hold"; holdReason: "WALLET_FUNDS_COMMITTED" | "VARIANCE_ALREADY_CREDITED" };
export async function dishonourCheque(i: { declarationId: string; reason: string; evidenceReference: string; eventKey: string }, rpc: RpcClient = client): Promise<DishonourOutcome> {
  need(uuid(i.declarationId) && text(i.reason, 512) && text(i.evidenceReference, 256) && KEY.test(i.eventKey));
  const r = object(await call(rpc, "dishonour_offline_cheque_v1", { p_declaration_id: i.declarationId, p_reason: i.reason.trim(), p_evidence_reference: i.evidenceReference.trim(), p_event_key: i.eventKey }));
  const state = confirmState(r, i.declarationId, ["dishonoured", "dishonour_hold"]);
  if (state === "dishonour_hold") {
    // A hold reverses nothing; it is shown as an unresolved exception, never as a completed dishonour.
    if (r.reversed !== false || (r.hold_reason !== "WALLET_FUNDS_COMMITTED" && r.hold_reason !== "VARIANCE_ALREADY_CREDITED")) throw new Error("Core did not confirm the dishonour hold");
    return { state, holdReason: r.hold_reason };
  }
  const reversed = flag(r.reversed);
  return { state: "dishonoured", reversed, reversedAppliedMinor: reversed ? minor(r.reversed_applied_minor) : 0, reversedWalletMinor: reversed ? minor(r.reversed_wallet_minor) : 0 };
}

// ---------------------------------------------------------------- Credit exposure, due dates and governed exceptions
export type CreditExposure = { gateEnabled: boolean; sanctionedLimitMinor: number; unpaidDispatchedMinor: number; activeReservedMinor: number; headroomMinor: number; overdueCount: number; unconfirmedDueDates: number;
  reservations: { id: string; invoiceId: string; amountMinor: number; state: "active" | "converted" | "released"; hasException: boolean; reservedAt: string }[] };
export async function getCreditExposure(companyId: string, rpc: RpcClient = client): Promise<CreditExposure> {
  need(uuid(companyId), "Valid company required");
  const r = object(await call(rpc, "list_credit_exposure_v1", { p_company_id: companyId }));
  const e = object(r.exposure);
  // Sanctioned credit is never repayment; a response that says otherwise is rejected outright.
  if (r.credit_is_repayment !== false || e.company_id !== companyId || typeof r.gate_enabled !== "boolean") throw new Error("Invalid credit exposure facts");
  const headroom = e.headroom_minor;
  if (typeof headroom !== "number" || !Number.isSafeInteger(headroom)) throw new Error("Invalid credit headroom");
  const limit = minor(e.sanctioned_limit_minor), unpaid = minor(e.unpaid_dispatched_credit_minor), reserved = minor(e.active_reserved_minor);
  if (limit - unpaid - reserved !== headroom) throw new Error("Credit exposure does not reconcile");
  const reservations = rows(r.reservations, "credit reservations").map(x => {
    if (!uuid(x.reservation_id) || !uuid(x.final_invoice_id) || (x.state !== "active" && x.state !== "converted" && x.state !== "released") || typeof x.has_exception !== "boolean") throw new Error("Invalid reservation record");
    const amountMinor = minor(x.amount_minor);
    if (amountMinor <= 0) throw new Error("Invalid reservation amount");
    return { id: x.reservation_id, invoiceId: x.final_invoice_id, amountMinor, state: x.state as "active" | "converted" | "released", hasException: x.has_exception, reservedAt: stamp(x.reserved_at) };
  });
  return { gateEnabled: r.gate_enabled, sanctionedLimitMinor: limit, unpaidDispatchedMinor: unpaid, activeReservedMinor: reserved, headroomMinor: headroom,
    overdueCount: minor(e.company_overdue_count), unconfirmedDueDates: minor(e.company_unconfirmed_due_dates), reservations };
}
export async function setInvoiceDueDate(i: { finalInvoiceId: string; dueDate: string; basis: "credit_days" | "commercial_version"; creditDays: number | null; reason: string; evidenceReference: string; idempotencyKey: string }, rpc: RpcClient = client) {
  need(uuid(i.finalInvoiceId) && DATE.test(i.dueDate) && text(i.reason, 512) && text(i.evidenceReference, 256) && KEY.test(i.idempotencyKey)
    && ((i.basis === "credit_days" && i.creditDays !== null && Number.isInteger(i.creditDays) && i.creditDays >= 0 && i.creditDays <= 365) || (i.basis === "commercial_version" && i.creditDays === null)));
  const r = object(await call(rpc, "set_final_invoice_due_date_v1", { p_final_invoice_id: i.finalInvoiceId, p_due_date: i.dueDate, p_basis: i.basis, p_credit_days: i.creditDays, p_reason: i.reason.trim(), p_evidence_reference: i.evidenceReference.trim(), p_idempotency_key: i.idempotencyKey }));
  if (r.final_invoice_id !== i.finalInvoiceId || r.due_date !== i.dueDate) throw new Error("Core did not confirm the due date");
  return { version: minor(r.version), alreadyApplied: flag(r.already_applied) };
}
export async function reserveCreditExposure(i: { finalInvoiceId: string; evidenceReference: string; idempotencyKey: string; overdueExceptionReason?: string }, rpc: RpcClient = client) {
  const reason = i.overdueExceptionReason?.trim();
  need(uuid(i.finalInvoiceId) && text(i.evidenceReference, 256) && KEY.test(i.idempotencyKey) && (reason === undefined || reason === "" || (reason.length >= 10 && reason.length <= 512)),
    "An overdue exception needs a reason of at least 10 characters");
  const r = object(await call(rpc, "reserve_credit_exposure_v1", { p_final_invoice_id: i.finalInvoiceId, p_evidence_reference: i.evidenceReference.trim(), p_idempotency_key: i.idempotencyKey, p_overdue_exception_reason: reason || null }));
  const amountMinor = minor(r.amount_minor);
  if (!uuid(r.reservation_id) || amountMinor <= 0 || (r.state !== "active" && r.state !== "converted" && r.state !== "released")) throw new Error("Core did not confirm the reservation");
  const expiresAt = r.expires_at === null ? null : stamp(r.expires_at);
  const validForClearance = flag(r.valid_for_clearance);
  if (validForClearance && r.state !== "active") throw new Error("Invalid reservation validity");
  return { reservationId: r.reservation_id, amountMinor, state: r.state as "active" | "converted" | "released", expiresAt, validForClearance, withException: r.exception_id != null, alreadyApplied: flag(r.already_applied) };
}
export async function releaseCreditExposure(i: { reservationId: string; reason: string }, rpc: RpcClient = client) {
  need(uuid(i.reservationId) && text(i.reason, 512));
  const r = object(await call(rpc, "release_credit_exposure_v1", { p_reservation_id: i.reservationId, p_reason: i.reason.trim() }));
  if (r.reservation_id !== i.reservationId || r.state !== "released") throw new Error("Core did not confirm the release");
  return { alreadyApplied: flag(r.already_applied) };
}


// Wave 1: exact Core #686 recovery and credit-term contracts. No new grants or table access.
export type DishonourRecoveryInput = {
  declarationId: string; receiptId: string; expectedMinor: number; amountMinor: number;
  bankReference: string; receivedOn: string; reason: string; evidenceReference: string; eventKey: string;
};
export async function reconcileDishonourHold(i: DishonourRecoveryInput, rpc: RpcClient = client) {
  const bank = i.bankReference.trim(), bankKey = bank.toLowerCase().split("#")[0];
  need(uuid(i.declarationId) && uuid(i.receiptId) && Number.isSafeInteger(i.expectedMinor) && i.expectedMinor > 0
    && i.amountMinor === i.expectedMinor && bank.length >= 6 && bank.length <= 64
    && bankKey.length >= 6 && !bankKey.startsWith("oa-alloc-") && DATE.test(i.receivedOn)
    && text(i.reason, 512) && text(i.evidenceReference, 256) && KEY.test(i.eventKey),
    "Full verified replacement funds and governed evidence are required");
  const r = object(await call(rpc, "reconcile_dishonour_hold_v1", {
    p_declaration_id: i.declarationId, p_bank_reference: bank, p_amount_minor: i.amountMinor,
    p_received_on: i.receivedOn, p_reason: i.reason.trim(), p_evidence_reference: i.evidenceReference.trim(), p_event_key: i.eventKey,
  }));
  confirmState(r, i.declarationId, ["dishonoured"]);
  if (r.reconciled !== true || r.receipt_id !== i.receiptId || minor(r.recovered_minor) !== i.expectedMinor) {
    throw new Error("Core did not confirm the exact replacement receipt");
  }
  return { declarationId: i.declarationId, receiptId: i.receiptId, recoveredMinor: i.expectedMinor, alreadyApplied: flag(r.already_applied) };
}

export type CreditTermProposalInput = {
  finalInvoiceId: string; creditDays: number; reason: string; evidenceReference: string; requestKey: string;
};
export async function proposeFinalInvoiceCreditTerm(i: CreditTermProposalInput, rpc: RpcClient = client) {
  need(uuid(i.finalInvoiceId) && Number.isSafeInteger(i.creditDays) && i.creditDays >= 0 && i.creditDays <= 365
    && text(i.reason, 512) && text(i.evidenceReference, 256) && KEY.test(i.requestKey),
    "An issued invoice, 0–365 credit days and governed evidence are required");
  const id = await call(rpc, "propose_final_invoice_credit_term_v1", {
    p_final_invoice_id: i.finalInvoiceId, p_credit_days: i.creditDays, p_reason: i.reason.trim(),
    p_evidence_reference: i.evidenceReference.trim(), p_request_key: i.requestKey,
  });
  if (!uuid(id)) throw new Error("Core did not confirm a proposal identity");
  return { proposalId: id };
}

// Only a future authorized Core proposal projection may supply this record.
// No current frontend is permitted to manufacture it from typed IDs or local state.
export type VerifiedCreditTermProposal = {
  proposalId: string; companyId: string; finalInvoiceId: string; proposedBy: string;
  state: "pending"; creditDays: number;
};
export async function approveFinalInvoiceCreditTerm(i: {
  proposal: VerifiedCreditTermProposal; companyId: string; actorId: string; actorRole: string;
  reason: string; evidenceReference: string;
}, rpc: RpcClient = client) {
  const p = i.proposal;
  need(uuid(p.proposalId) && uuid(p.finalInvoiceId) && uuid(p.companyId) && p.companyId === i.companyId
    && uuid(p.proposedBy) && uuid(i.actorId) && p.proposedBy !== i.actorId
    && p.state === "pending" && Number.isSafeInteger(p.creditDays) && p.creditDays >= 0 && p.creditDays <= 365
    && ["OWNER", "ADMIN", "SUPER_ADMIN"].includes(i.actorRole)
    && text(i.reason, 512) && text(i.evidenceReference, 256),
    "Independent management approval of a verified pending proposal is required");
  const id = await call(rpc, "approve_final_invoice_credit_term_v1", {
    p_proposal_id: p.proposalId, p_reason: i.reason.trim(), p_evidence_reference: i.evidenceReference.trim(),
  });
  need(id === p.proposalId, "Core did not acknowledge the requested proposal");
  // The UUID is an acknowledgment, not a separate approval readback.
  return { proposalId: p.proposalId, readbackVerified: false as const };
}
