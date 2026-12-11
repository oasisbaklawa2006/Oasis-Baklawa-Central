import { describe, expect, it, vi } from "vitest";
import type { CoreRpcClient } from "../coreRpc";
import {
  CREDIT_TERMS_PAGE_LIMIT, evaluateCheckerReview, listFinalInvoiceCreditTerms, listFinalInvoiceCreditTermsPage, readbackCreditTermProposal,
  describeCheckerBlocker, type CreditTermProposal,
} from "../finalInvoiceCreditTermsContract";

const COMPANY = "11111111-1111-4111-8111-111111111111";
const INVOICE = "22222222-2222-4222-8222-222222222222";
const MAKER = "33333333-3333-4333-8333-333333333333";
const CHECKER = "44444444-4444-4444-8444-444444444444";
const pid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const row = (n: number, extra: Record<string, unknown> = {}) => ({
  proposal_id: pid(n), company_id: COMPANY, final_invoice_id: INVOICE, invoice_number: "INV-1", commercial_version_id: pid(900), version: 1, credit_days: 30,
  proposed_by: MAKER, proposed_at: "2026-12-10T10:00:00Z", proposal_reason: "terms", proposal_evidence_reference: "ev", approved_by: null, approved_at: null,
  approval_reason: null, approval_evidence_reference: null, approval_state: "pending", is_current: true, ...extra,
});

function client(...results: Array<{ data?: unknown; error?: { code?: string; message?: string } | null }>) {
  const rpc = vi.fn();
  for (const r of results) rpc.mockResolvedValueOnce({ data: r.data ?? null, error: r.error ?? null });
  return { rpc } as unknown as CoreRpcClient & { rpc: ReturnType<typeof vi.fn> };
}

describe("WA-05 credit-term read contract (Core #689)", () => {
  it("calls the exact Core signature and parses a pending proposal", async () => {
    const c = client({ data: [row(1)] });
    const result = await listFinalInvoiceCreditTermsPage(c, { companyId: COMPANY, finalInvoiceId: INVOICE });
    expect(c.rpc).toHaveBeenCalledWith("list_final_invoice_credit_terms_v1", {
      p_company_id: COMPANY, p_final_invoice_id: INVOICE, p_proposal_id: null, p_after_proposal_id: null, p_limit: 50,
    });
    expect(result.ok && result.proposals[0]).toMatchObject({ proposalId: pid(1), approvalState: "pending", isCurrent: true, proposedBy: MAKER, creditDays: 30 });
  });

  it("never calls a writer, only the read projection", async () => {
    const c = client({ data: [row(1)] });
    await listFinalInvoiceCreditTerms(c, { companyId: COMPANY });
    expect(c.rpc.mock.calls.every(([name]) => name === "list_final_invoice_credit_terms_v1")).toBe(true);
  });

  it("rejects invalid scope locally without calling Core", async () => {
    const c = client({ data: [] });
    for (const q of [{ companyId: "x" }, { companyId: COMPANY, limit: 0 }, { companyId: COMPANY, limit: 101 }, { companyId: COMPANY, proposalId: pid(1), afterProposalId: pid(2) }, { companyId: COMPANY, finalInvoiceId: "bad" }]) {
      expect(await listFinalInvoiceCreditTermsPage(c, q)).toEqual({ ok: false, failure: "scope" });
    }
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("fails closed on a row for another company, another invoice or an inconsistent approval", async () => {
    const bad = [
      row(1, { company_id: "55555555-5555-4555-8555-555555555555" }),
      row(1, { final_invoice_id: "55555555-5555-4555-8555-555555555555" }),
      row(1, { approval_state: "approved" }),
      row(1, { approved_by: CHECKER, approved_at: "2026-12-10T11:00:00Z" }),
      row(1, { approval_state: "approved", approved_by: CHECKER, approved_at: "nope" }),
      row(1, { approval_state: "maybe" }),
      row(1, { credit_days: 366 }),
      row(1, { is_current: "yes" }),
      row(1, { invoice_number: " " }),
    ];
    for (const b of bad) expect(await listFinalInvoiceCreditTermsPage(client({ data: [b] }), { companyId: COMPANY, finalInvoiceId: INVOICE })).toEqual({ ok: false, failure: "unknown" });
  });

  it("accepts a consistent approved row and keeps approval and currency as separate facts", async () => {
    const approved = row(1, { approval_state: "approved", approved_by: CHECKER, approved_at: "2026-12-10T11:00:00Z", approval_reason: "ok", approval_evidence_reference: "e2", is_current: false });
    const result = await listFinalInvoiceCreditTermsPage(client({ data: [approved] }), { companyId: COMPANY });
    expect(result.ok && result.proposals[0]).toMatchObject({ approvalState: "approved", approvedBy: CHECKER, isCurrent: false });
  });

  it("fails closed on duplicate or non-ascending proposal ids and over-limit pages", async () => {
    expect(await listFinalInvoiceCreditTermsPage(client({ data: [row(2), row(2)] }), { companyId: COMPANY })).toEqual({ ok: false, failure: "unknown" });
    expect(await listFinalInvoiceCreditTermsPage(client({ data: [row(3), row(2)] }), { companyId: COMPANY })).toEqual({ ok: false, failure: "unknown" });
    expect(await listFinalInvoiceCreditTermsPage(client({ data: [row(1)] }), { companyId: COMPANY, afterProposalId: pid(5) })).toEqual({ ok: false, failure: "unknown" });
    expect(await listFinalInvoiceCreditTermsPage(client({ data: [row(1), row(2)] }), { companyId: COMPANY, limit: 1 })).toEqual({ ok: false, failure: "unknown" });
  });

  it("classifies Core errors", async () => {
    expect(await listFinalInvoiceCreditTermsPage(client({ error: { code: "42501", message: "CREDIT_TERM_READ_FORBIDDEN" } }), { companyId: COMPANY })).toEqual({ ok: false, failure: "forbidden" });
    expect(await listFinalInvoiceCreditTermsPage(client({ error: { code: "22023", message: "CREDIT_TERM_READ_SCOPE_INVALID" } }), { companyId: COMPANY })).toEqual({ ok: false, failure: "scope" });
    expect(await listFinalInvoiceCreditTermsPage(client({ error: { code: "PGRST202", message: "Could not find the function public.list_final_invoice_credit_terms_v1" } }), { companyId: COMPANY })).toEqual({ ok: false, failure: "unavailable" });
  });

  it("pages by keyset and reports truncation at the page ceiling", async () => {
    const full = Array.from({ length: CREDIT_TERMS_PAGE_LIMIT }, (_, i) => row(i + 1));
    const c = client({ data: full }, { data: [row(CREDIT_TERMS_PAGE_LIMIT + 1)] });
    const result = await listFinalInvoiceCreditTerms(c, { companyId: COMPANY });
    expect(c.rpc.mock.calls[1][1]).toMatchObject({ p_after_proposal_id: pid(CREDIT_TERMS_PAGE_LIMIT), p_limit: CREDIT_TERMS_PAGE_LIMIT });
    expect(result.ok && result.proposals.length).toBe(CREDIT_TERMS_PAGE_LIMIT + 1);
    const pages = Array.from({ length: 5 }, (_, p) => ({ data: Array.from({ length: CREDIT_TERMS_PAGE_LIMIT }, (_, i) => row(p * CREDIT_TERMS_PAGE_LIMIT + i + 1)) }));
    const capped = await listFinalInvoiceCreditTerms(client(...pages), { companyId: COMPANY });
    expect(capped.ok && capped.truncated).toBe(true);
  });

  it("fresh readback binds to the exact proposal id", async () => {
    const c = client({ data: [row(7)] }, { data: [row(8)] }, { data: [] });
    const ok = await readbackCreditTermProposal(c, COMPANY, pid(7));
    expect(c.rpc.mock.calls[0][1]).toMatchObject({ p_proposal_id: pid(7), p_limit: 1 });
    expect(ok.ok && ok.proposal?.proposalId).toBe(pid(7));
    expect(await readbackCreditTermProposal(c, COMPANY, pid(7))).toEqual({ ok: false, failure: "unknown" });
    expect(await readbackCreditTermProposal(c, COMPANY, pid(7))).toEqual({ ok: true, proposal: null });
  });
});

describe("checker review evaluation", () => {
  const base = (over: Partial<CreditTermProposal> = {}) => ({ proposalId: pid(1), companyId: COMPANY, finalInvoiceId: INVOICE, invoiceNumber: "INV-1", commercialVersionId: pid(9), version: 1, creditDays: 30, proposedBy: MAKER, proposedAt: "2026-12-10T10:00:00Z",
    proposalReason: null, proposalEvidenceReference: null, approvedBy: null, approvedAt: null, approvalReason: null, approvalEvidenceReference: null, approvalState: "pending", isCurrent: true, ...over } as CreditTermProposal);

  it("is reviewable only for pending, current, independent management", () => {
    expect(evaluateCheckerReview(base(), { actorId: CHECKER, isManagement: true })).toEqual({ reviewable: true, blockers: [] });
  });
  it("reports each blocker independently", () => {
    expect(evaluateCheckerReview(base(), { actorId: MAKER.toUpperCase(), isManagement: true }).blockers).toEqual(["same_actor"]);
    expect(evaluateCheckerReview(base(), { actorId: CHECKER, isManagement: false }).blockers).toEqual(["not_management"]);
    expect(evaluateCheckerReview(base({ isCurrent: false }), { actorId: CHECKER, isManagement: true }).blockers).toEqual(["superseded"]);
    expect(evaluateCheckerReview(base({ approvalState: "approved" }), { actorId: CHECKER, isManagement: true }).blockers).toEqual(["already_approved"]);
    expect(describeCheckerBlocker("same_actor")).toMatch(/independent/);
  });
});
