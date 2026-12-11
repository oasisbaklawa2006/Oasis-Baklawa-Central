import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { FinanceActionHeldError, getRepaymentReview } from "../oaFinPay002Client";
import {
  creditInvoiceVariance, decideBeneficiary, decideWithdrawal, dishonourCheque, getCreditExposure, listReceipts, postReceipt, realizeCheque,
  reserveCreditExposure, reviewCash, setInvoiceDueDate, reconcileDishonourHold, proposeFinalInvoiceCreditTerm, approveFinalInvoiceCreditTerm,
} from "../oaFinPay002ActionsClient";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const KEY = "stable-request-key-1234";
const ok = (data: unknown) => ({ rpc: vi.fn().mockResolvedValue({ data, error: null }) });
const fail = (code: string, message: string) => ({ rpc: vi.fn().mockResolvedValue({ data: null, error: { code, message } }) });

describe("held versus refused governed actions", () => {
  it("reports an ungranted RPC as held, not as a failed request", async () => {
    const rpc = fail("42501", "permission denied for function decide_company_beneficiary_v1");
    await expect(decideBeneficiary({ beneficiaryId: A, action: "verify", reason: "ok", evidenceReference: "ev", eventKey: KEY }, rpc)).rejects.toBeInstanceOf(FinanceActionHeldError);
  });
  it("keeps a Core role refusal distinct from a held action", async () => {
    const rpc = fail("42501", "COMPANY_BENEFICIARY_APPROVER_REQUIRED");
    const error = await decideBeneficiary({ beneficiaryId: A, action: "verify", reason: "ok", evidenceReference: "ev", eventKey: KEY }, rpc).catch(e => e);
    expect(error).not.toBeInstanceOf(FinanceActionHeldError);
    expect(error.message).toBe("COMPANY_BENEFICIARY_APPROVER_REQUIRED");
  });
  it("still says when the contract is not deployed", async () => {
    await expect(decideBeneficiary({ beneficiaryId: A, action: "verify", reason: "ok", evidenceReference: "ev", eventKey: KEY }, fail("PGRST202", "missing"))).rejects.toThrow("not deployed");
  });
  it("refuses incomplete evidence before calling Core", async () => {
    const rpc = ok({});
    await expect(decideBeneficiary({ beneficiaryId: A, action: "verify", reason: " ", evidenceReference: "ev", eventKey: KEY }, rpc)).rejects.toThrow();
    await expect(decideBeneficiary({ beneficiaryId: A, action: "verify", reason: "ok", evidenceReference: "ev", eventKey: "short" }, rpc)).rejects.toThrow();
    expect(rpc.rpc).not.toHaveBeenCalled();
  });
});

describe("beneficiary and withdrawal decisions are confirmed by Core", () => {
  it("accepts only the state the action should produce", async () => {
    await expect(decideBeneficiary({ beneficiaryId: A, action: "verify", reason: "ok", evidenceReference: "ev", eventKey: KEY }, ok({ beneficiary_id: A, state: "verified", already_applied: false }))).resolves.toMatchObject({ state: "verified" });
    await expect(decideBeneficiary({ beneficiaryId: A, action: "verify", reason: "ok", evidenceReference: "ev", eventKey: KEY }, ok({ beneficiary_id: A, state: "pending", already_applied: false }))).rejects.toThrow("did not confirm");
    await expect(decideBeneficiary({ beneficiaryId: A, action: "revoke", reason: "ok", evidenceReference: "ev", eventKey: KEY }, ok({ beneficiary_id: B, state: "revoked", already_applied: false }))).rejects.toThrow("did not confirm");
  });
  it("requires a bank reference only for confirming a payout", async () => {
    const base = { requestId: A, reason: "ok", evidenceReference: "ev", eventKey: KEY };
    await expect(decideWithdrawal({ ...base, action: "confirm_paid" }, ok({}))).rejects.toThrow();
    await expect(decideWithdrawal({ ...base, action: "reserve", bankReference: "BANK1" }, ok({}))).rejects.toThrow();
    await expect(decideWithdrawal({ ...base, action: "confirm_paid", bankReference: "BANK1" }, ok({ request_id: A, status: "paid", already_applied: false }))).resolves.toMatchObject({ status: "paid" });
    await expect(decideWithdrawal({ ...base, action: "cancel" }, ok({ request_id: A, status: "cancelled", already_applied: false }))).resolves.toMatchObject({ status: "cancelled" });
    await expect(decideWithdrawal({ ...base, action: "cancel" }, ok({ request_id: A, status: "reserved", already_applied: false }))).rejects.toThrow("did not confirm");
  });
  it("does not accept a wrong outcome but tolerates an idempotent replay at a later status", async () => {
    const base = { requestId: A, action: "reserve" as const, reason: "ok", evidenceReference: "ev", eventKey: KEY };
    await expect(decideWithdrawal(base, ok({ request_id: A, status: "paid", already_applied: false }))).rejects.toThrow("did not confirm");
    await expect(decideWithdrawal(base, ok({ request_id: A, status: "paid", already_applied: true }))).resolves.toMatchObject({ alreadyApplied: true });
  });
});

describe("receipts conserve value and never refund", () => {
  const input = { companyId: A, bankReference: "UTR123456", amountMinor: 120000, receivedOn: "2026-12-10", proofEvidenceReference: "proof", verificationEvidenceReference: "ver", selectedInvoiceIds: [B], idempotencyKey: KEY };
  const posted = { receipt_id: C, amount_minor: 120000, applied_minor: 100000, wallet_credit_minor: 20000, auto_refund_minor: 0, already_applied: false,
    allocations: [{ proforma_invoice_id: B, allocated_minor: 100000, basis: "selected" }] };
  it("accepts a conserved receipt and reports the wallet credit", async () => {
    await expect(postReceipt(input, ok(posted))).resolves.toMatchObject({ appliedMinor: 100000, walletCreditMinor: 20000 });
  });
  it("rejects anything that does not conserve value or that claims a refund", async () => {
    for (const patch of [{ wallet_credit_minor: 1 }, { auto_refund_minor: 1 }, { amount_minor: 120001, applied_minor: 100001 }, { allocations: [{ proforma_invoice_id: B, allocated_minor: 1, basis: "fifo" }] }]) {
      await expect(postReceipt(input, ok({ ...posted, ...patch }))).rejects.toThrow();
    }
  });
  it("validates the request before calling Core", async () => {
    const rpc = ok(posted);
    for (const bad of [{ amountMinor: 0 }, { amountMinor: 1.5 }, { bankReference: "x" }, { receivedOn: "10-12-2026" }, { selectedInvoiceIds: [B, B] }, { idempotencyKey: "short" }]) {
      await expect(postReceipt({ ...input, ...bad }, rpc)).rejects.toThrow();
    }
    expect(rpc.rpc).not.toHaveBeenCalled();
  });
  it("requires the variance credit to be positive and refund-free", async () => {
    await expect(creditInvoiceVariance({ finalInvoiceId: A, idempotencyKey: KEY }, ok({ final_invoice_id: A, wallet_credit_minor: 20000, auto_refund_minor: 0, already_applied: false }))).resolves.toMatchObject({ walletCreditMinor: 20000 });
    await expect(creditInvoiceVariance({ finalInvoiceId: A, idempotencyKey: KEY }, ok({ final_invoice_id: A, wallet_credit_minor: 0, auto_refund_minor: 0, already_applied: false }))).rejects.toThrow();
    await expect(creditInvoiceVariance({ finalInvoiceId: A, idempotencyKey: KEY }, ok({ final_invoice_id: A, wallet_credit_minor: 5, auto_refund_minor: 5, already_applied: false }))).rejects.toThrow();
  });
  it("lists receipts only when they reconcile", async () => {
    const row = { receipt_id: A, bank_reference: "UTR123456", amount_minor: 100, applied_minor: 60, wallet_credit_minor: 40, received_on: "2026-12-10", posted_at: "2026-12-10T10:00:00Z" };
    await expect(listReceipts(B, ok([row]))).resolves.toHaveLength(1);
    await expect(listReceipts(B, ok([{ ...row, wallet_credit_minor: 41 }]))).rejects.toThrow("reconcile");
  });
});

describe("offline cash, cheque and dishonour outcomes", () => {
  const cash = { declarationId: A, reason: "ok", evidenceReference: "ev", eventKey: KEY };
  const verified = { ...cash, action: "verify" as const, payerIdentityKey: "payer-key-001", noEvent: true, bankDepositReference: "HANDOVER-001" };
  it("needs a legal payer identity to verify cash", async () => {
    const rpc = ok({});
    await expect(reviewCash({ ...cash, action: "verify" }, rpc)).rejects.toThrow("payer");
    await expect(reviewCash({ ...cash, action: "verify", payerIdentityKey: "short" }, rpc)).rejects.toThrow("payer");
    expect(rpc.rpc).not.toHaveBeenCalled();
  });
  it("needs a linked event or an explicit no-event determination, and a sane deposit reference", async () => {
    const rpc = ok({});
    await expect(reviewCash({ ...cash, action: "verify", payerIdentityKey: "payer-key-001" }, rpc)).rejects.toThrow("no event");
    await expect(reviewCash({ ...verified, eventRef: "event-wedding-1" }, rpc)).rejects.toThrow("no event");
    await expect(reviewCash({ ...verified, bankDepositReference: "x" }, rpc)).rejects.toThrow("deposit");
    expect(rpc.rpc).not.toHaveBeenCalled();
  });
  it("sends the determination and the verified deposit reference to Core", async () => {
    const rpc = ok({ declaration_id: A, state: "posted", receipt_id: B, already_applied: false });
    await reviewCash({ ...verified, bankDepositReference: " SLIP-DEP-0001 " }, rpc);
    expect(rpc.rpc).toHaveBeenLastCalledWith("review_offline_cash_v1", expect.objectContaining({ p_no_event_confirmed: true, p_event_ref: null, p_bank_deposit_reference: "SLIP-DEP-0001" }));
    await reviewCash({ ...cash, action: "verify", payerIdentityKey: "payer-key-001", eventRef: "event-wedding-1", bankDepositReference: "HANDOVER-002" }, rpc);
    expect(rpc.rpc).toHaveBeenLastCalledWith("review_offline_cash_v1", expect.objectContaining({ p_no_event_confirmed: false, p_event_ref: "event-wedding-1", p_bank_deposit_reference: "HANDOVER-002" }));
  });
  it("treats a statutory block as blocked, never as a posted receipt", async () => {
    const result = await reviewCash(verified, ok({ declaration_id: A, state: "cash_exception", blocked: true, already_applied: false }));
    expect(result).toMatchObject({ state: "cash_exception", blocked: true, receiptId: null });
    await expect(reviewCash(verified, ok({ declaration_id: A, state: "cash_exception", already_applied: false }))).rejects.toThrow();
  });
  it("requires the receipt for a posted cash decision and a cleared cheque", async () => {
    await expect(reviewCash(verified, ok({ declaration_id: A, state: "posted", receipt_id: B, already_applied: false }))).resolves.toMatchObject({ receiptId: B });
    await expect(reviewCash(verified, ok({ declaration_id: A, state: "posted", already_applied: false }))).rejects.toThrow("receipt");
    await expect(realizeCheque({ declarationId: A, bankReference: "CLR-0001", clearedOn: "2026-12-09", clearingEvidenceReference: "stmt", eventKey: KEY }, ok({ declaration_id: A, state: "realized", already_applied: false }))).rejects.toThrow("receipt");
  });
  it("types a completed reversal and a hold differently", async () => {
    await expect(dishonourCheque(cash, ok({ declaration_id: A, state: "dishonoured", reversed: true, reversed_applied_minor: 60000, reversed_wallet_minor: 30000, already_applied: false })))
      .resolves.toEqual({ state: "dishonoured", reversed: true, reversedAppliedMinor: 60000, reversedWalletMinor: 30000 });
    await expect(dishonourCheque(cash, ok({ declaration_id: A, state: "dishonour_hold", reversed: false, hold_reason: "WALLET_FUNDS_COMMITTED", already_applied: false })))
      .resolves.toEqual({ state: "dishonour_hold", holdReason: "WALLET_FUNDS_COMMITTED" });
  });
  it("rejects a hold that claims to have reversed money or has an unknown reason", async () => {
    await expect(dishonourCheque(cash, ok({ declaration_id: A, state: "dishonour_hold", reversed: true, hold_reason: "WALLET_FUNDS_COMMITTED" }))).rejects.toThrow();
    await expect(dishonourCheque(cash, ok({ declaration_id: A, state: "dishonour_hold", reversed: false, hold_reason: "OTHER" }))).rejects.toThrow();
  });
});

describe("credit exposure facts", () => {
  const facts = { gate_enabled: false, credit_is_repayment: false, exposure: { company_id: A, sanctioned_limit_minor: 1000000, unpaid_dispatched_credit_minor: 600000, active_reserved_minor: 300000,
    headroom_minor: 100000, company_overdue_count: 0, company_unconfirmed_due_dates: 1 },
    reservations: [{ reservation_id: B, final_invoice_id: C, amount_minor: 300000, state: "active", has_exception: false, reserved_at: "2026-12-10T10:00:00Z" }] };
  it("shows reconciled exposure and carries the gate state", async () => {
    await expect(getCreditExposure(A, ok(facts))).resolves.toMatchObject({ gateEnabled: false, headroomMinor: 100000, unconfirmedDueDates: 1 });
  });
  it("rejects facts that treat credit as repayment or do not reconcile", async () => {
    await expect(getCreditExposure(A, ok({ ...facts, credit_is_repayment: true }))).rejects.toThrow();
    await expect(getCreditExposure(A, ok({ ...facts, exposure: { ...facts.exposure, headroom_minor: 1 } }))).rejects.toThrow("reconcile");
    await expect(getCreditExposure(B, ok(facts))).rejects.toThrow();
  });
  it("allows a negative headroom to be shown, since a withdrawn limit can cause it", async () => {
    const over = { ...facts, exposure: { ...facts.exposure, sanctioned_limit_minor: 0, headroom_minor: -900000 } };
    await expect(getCreditExposure(A, ok(over))).resolves.toMatchObject({ headroomMinor: -900000 });
  });
  it("validates due dates and exception reasons before calling Core", async () => {
    const rpc = ok({});
    await expect(setInvoiceDueDate({ finalInvoiceId: A, dueDate: "2026-12-31", basis: "credit_days", creditDays: null, reason: "r", evidenceReference: "e", idempotencyKey: KEY }, rpc)).rejects.toThrow();
    await expect(setInvoiceDueDate({ finalInvoiceId: A, dueDate: "2026-12-31", basis: "commercial_version", creditDays: 30, reason: "r", evidenceReference: "e", idempotencyKey: KEY }, rpc)).rejects.toThrow();
    await expect(reserveCreditExposure({ finalInvoiceId: A, evidenceReference: "e", idempotencyKey: KEY, overdueExceptionReason: "too short" }, rpc)).rejects.toThrow("10 characters");
    expect(rpc.rpc).not.toHaveBeenCalled();
    await expect(reserveCreditExposure({ finalInvoiceId: A, evidenceReference: "e", idempotencyKey: KEY, overdueExceptionReason: "Director approved shipment" }, ok({ reservation_id: B, amount_minor: 300000, state: "active", exception_id: C, expires_at: null, valid_for_clearance: true, already_applied: false }))).resolves.toMatchObject({ withException: true });
  });
});

describe("repayment review keeps credit separate and reads real due dates", () => {
  const line = { invoice_id: A, order_id: B, invoice_number: "INV-1", currency: "INR", gross_minor: 100000, cash_verified_minor: 10000, wallet_applied_minor: 5000, approved_credit_minor: 85000,
    unpaid_before_adjustments_minor: 85000, adjustment_count: 0, ambiguous_invoice_binding: false, due_date_confirmed: true, due_date: "2026-12-31" };
  const review = (row: unknown) => ({ contract: "OA-FIN-PAY-002", company_id: C, credit_is_repayment: false, review_only: true, auto_credit_authorization_ready: false, truncated: false, rows: [row] });
  it("accepts a confirmed due date and still excludes credit from repayment", async () => {
    await expect(getRepaymentReview(C, ok(review(line)))).resolves.toMatchObject({ rows: [{ dueDateConfirmed: true, dueDate: "2026-12-31", unpaidMinor: 85000, creditMinor: 85000 }] });
  });
  it("rejects an unconfirmed row that carries a date, and a malformed date", async () => {
    await expect(getRepaymentReview(C, ok(review({ ...line, due_date_confirmed: false })))).rejects.toThrow();
    await expect(getRepaymentReview(C, ok(review({ ...line, due_date: "31/12/2026" })))).rejects.toThrow();
  });
});

it("requires a verified handover reference and distinguishes an expired reservation replay", async () => {
  const rpc = ok({});
  await expect(reviewCash({ declarationId: A, action: "verify", reason: "ok", evidenceReference: "ev", eventKey: KEY, payerIdentityKey: "payer-key-001", noEvent: true }, rpc)).rejects.toThrow("handover");
  expect(rpc.rpc).not.toHaveBeenCalled();
  await expect(reserveCreditExposure({ finalInvoiceId: A, evidenceReference: "e", idempotencyKey: KEY }, ok({ reservation_id: B, amount_minor: 300000, state: "active", exception_id: null, expires_at: "2026-12-10T10:00:00Z", valid_for_clearance: false, already_applied: true }))).resolves.toMatchObject({ validForClearance: false, alreadyApplied: true, expiresAt: "2026-12-10T10:00:00Z" });
});

describe("Wave 1 exact Core contract boundaries", () => {
  const cash = { declarationId: A, action: "verify" as const, reason: "verified evidence", evidenceReference: "evidence", eventKey: KEY, payerIdentityKey: "payer-001", noEvent: true, bankDepositReference: "DEPOSIT-001" };
  it.each([
    { reason: "OFFLINE_COLLECTION_DATE_VERIFICATION_REQUIRED", expected: "OFFLINE_COLLECTION_DATE_VERIFICATION_REQUIRED" },
    { reason: "OFFLINE_COLLECTION_EVENT_DETERMINATION_REQUIRED", expected: "OFFLINE_COLLECTION_EVENT_DETERMINATION_REQUIRED" },
    { reason: undefined, expected: null },
    { reason: null, expected: null },
    { reason: "NEW_CORE_REASON", expected: "UNKNOWN_CORE_CASH_EXCEPTION" },
  ])("maps cash exception $reason to $expected", async ({ reason, expected }) => {
    const result = await reviewCash(cash, ok({ declaration_id: A, state: "cash_exception", blocked: true, hold_reason: reason, already_applied: false }));
    expect(result).toMatchObject({ blocked: true, receiptId: null, holdReason: expected });
  });
  const recovery = { declarationId: A, receiptId: B, expectedMinor: 60000, amountMinor: 60000, bankReference: "NEW-BANK-001", receivedOn: "2026-12-11", reason: "replacement", evidenceReference: "bank evidence", eventKey: KEY };
  const result = { declaration_id: A, state: "dishonoured", reconciled: true, receipt_id: B, recovered_minor: 60000, already_applied: false };
  it("validates replacement amount, exact RPC args, identity and replay", async () => {
    const rpc = ok(result);
    await expect(reconcileDishonourHold(recovery, rpc)).resolves.toMatchObject({ receiptId: B, recoveredMinor: 60000, alreadyApplied: false });
    expect(rpc.rpc).toHaveBeenCalledWith("reconcile_dishonour_hold_v1", { p_declaration_id: A, p_bank_reference: "NEW-BANK-001", p_amount_minor: 60000, p_received_on: "2026-12-11", p_reason: "replacement", p_evidence_reference: "bank evidence", p_event_key: KEY });
    await expect(reconcileDishonourHold(recovery, ok({ ...result, already_applied: true }))).resolves.toMatchObject({ alreadyApplied: true });
    for (const patch of [{ reconciled: false }, { recovered_minor: 59999 }, { receipt_id: C }, { state: "dishonour_hold" }]) await expect(reconcileDishonourHold(recovery, ok({ ...result, ...patch }))).rejects.toThrow();
    rpc.rpc.mockClear();
    for (const patch of [{ amountMinor: 59999 }, { bankReference: "oa-alloc-123" }, { eventKey: "short" }]) await expect(reconcileDishonourHold({ ...recovery, ...patch }, rpc)).rejects.toThrow();
    expect(rpc.rpc).not.toHaveBeenCalled();
    await expect(reconcileDishonourHold(recovery, fail("42501", "OFFLINE_COLLECTION_INDEPENDENT_REVIEW_REQUIRED"))).rejects.toThrow("INDEPENDENT_REVIEW");
    await expect(reconcileDishonourHold(recovery, fail("42501", "permission denied for function reconcile_dishonour_hold_v1"))).rejects.toBeInstanceOf(FinanceActionHeldError);
  });
  it("binds the exact proposal RPC and rejects unsupported days or missing acknowledgement", async () => {
    const input = { finalInvoiceId: A, creditDays: 30, reason: "terms", evidenceReference: "ev", requestKey: KEY };
    const rpc = ok(B);
    await expect(proposeFinalInvoiceCreditTerm(input, rpc)).resolves.toEqual({ proposalId: B });
    expect(rpc.rpc).toHaveBeenCalledWith("propose_final_invoice_credit_term_v1", { p_final_invoice_id: A, p_credit_days: 30, p_reason: "terms", p_evidence_reference: "ev", p_request_key: KEY });
    rpc.rpc.mockClear();
    for (const creditDays of [-1, 1.5, 366]) await expect(proposeFinalInvoiceCreditTerm({ ...input, creditDays }, rpc)).rejects.toThrow();
    expect(rpc.rpc).not.toHaveBeenCalled();
    await expect(proposeFinalInvoiceCreditTerm(input, ok({ id: B }))).rejects.toThrow();
  });
  it("requires independent management, exact company and proposal acknowledgment without claiming readback", async () => {
    const input = { proposal: { proposalId: B, companyId: A, finalInvoiceId: C, proposedBy: A, state: "pending" as const, creditDays: 30 }, companyId: A, actorId: C, actorRole: "OWNER", reason: "approved", evidenceReference: "ev" };
    const rpc = ok(B);
    await expect(approveFinalInvoiceCreditTerm(input, rpc)).resolves.toEqual({ proposalId: B, readbackVerified: false });
    expect(rpc.rpc).toHaveBeenCalledWith("approve_final_invoice_credit_term_v1", { p_proposal_id: B, p_reason: "approved", p_evidence_reference: "ev" });
    rpc.rpc.mockClear();
    for (const patch of [{ actorId: A }, { actorRole: "FINANCE_HEAD" }, { companyId: C }]) await expect(approveFinalInvoiceCreditTerm({ ...input, ...patch }, rpc)).rejects.toThrow("Independent");
    expect(rpc.rpc).not.toHaveBeenCalled();
    await expect(approveFinalInvoiceCreditTerm(input, ok(A))).rejects.toThrow("acknowledge");
    await expect(approveFinalInvoiceCreditTerm(input, fail("40001", "CREDIT_TERM_PROPOSAL_STALE"))).rejects.toThrow("STALE");
    await expect(approveFinalInvoiceCreditTerm(input, fail("42501", "permission denied for function approve_final_invoice_credit_term_v1"))).rejects.toBeInstanceOf(FinanceActionHeldError);
  });
});
