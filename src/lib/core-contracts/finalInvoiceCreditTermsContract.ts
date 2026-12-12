import { callCoreRpc, errorHas, isRpcUnavailable, isUuid, type CoreRpcClient } from "./coreRpc";

/**
 * WA-05 (Core #689): list_final_invoice_credit_terms_v1(p_company_id, p_final_invoice_id?, p_proposal_id?,
 * p_after_proposal_id?, p_limit = 50) -> credit-term proposals with their immutable approval record.
 *
 * Authority: active internal staff with AAL2 and a Finance/management role, company bound exactly. This is the internal
 * Finance read, not a buyer API. Approval history (`approvalState`) and current-version eligibility (`isCurrent`) are
 * SEPARATE facts and neither authorizes any mutation. Both Core writers (propose/approve) stay revoked until activation, so
 * this contract is read-only and never calls them. Stable UUID keyset order; limit 1-100.
 */
export const CREDIT_TERMS_PAGE_LIMIT = 100;
export const CREDIT_TERMS_MAX_PAGES = 5;

export type CreditTermApprovalState = "pending" | "approved";

export interface CreditTermProposal {
  proposalId: string;
  companyId: string;
  finalInvoiceId: string;
  invoiceNumber: string;
  commercialVersionId: string;
  version: number;
  creditDays: number;
  proposedBy: string;
  proposedAt: string;
  proposalReason: string | null;
  proposalEvidenceReference: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  approvalReason: string | null;
  approvalEvidenceReference: string | null;
  approvalState: CreditTermApprovalState;
  /** Issued invoice, matching commercial version and the latest proposal. Does not imply approval or permission. */
  isCurrent: boolean;
}

export type CreditTermsFailure = "forbidden" | "scope" | "unavailable" | "unknown";

export type CreditTermsPage =
  | { ok: true; proposals: readonly CreditTermProposal[]; nextAfterProposalId: string | null }
  | { ok: false; failure: CreditTermsFailure };

export type CreditTermsList =
  | { ok: true; proposals: readonly CreditTermProposal[]; truncated: boolean }
  | { ok: false; failure: CreditTermsFailure };

export interface CreditTermsQuery {
  companyId: string;
  finalInvoiceId?: string | null;
  proposalId?: string | null;
  afterProposalId?: string | null;
  limit?: number;
}

function classify(error: { code?: string | null; message?: string | null }): CreditTermsFailure {
  if (isRpcUnavailable(error)) return "unavailable";
  if (errorHas(error, "CREDIT_TERM_READ_FORBIDDEN", "42501")) return "forbidden";
  if (errorHas(error, "CREDIT_TERM_READ_SCOPE_INVALID", "22023")) return "scope";
  return "unknown";
}

const nullableText = (v: unknown): string | null | undefined =>
  v === null ? null : typeof v === "string" ? v : undefined;
const timestamp = (v: unknown): string | null => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null);
const wholeNumber = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;

function parseProposal(raw: unknown, query: CreditTermsQuery): CreditTermProposal | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (!isUuid(r.proposal_id) || !isUuid(r.company_id) || !isUuid(r.final_invoice_id) || !isUuid(r.commercial_version_id)) return null;
  if (!isUuid(r.proposed_by)) return null;
  // Exact binding: a row for another company, invoice or proposal than the one requested is never displayed.
  if (r.company_id.toLowerCase() !== query.companyId.toLowerCase()) return null;
  if (query.finalInvoiceId && r.final_invoice_id.toLowerCase() !== query.finalInvoiceId.toLowerCase()) return null;
  if (query.proposalId && r.proposal_id.toLowerCase() !== query.proposalId.toLowerCase()) return null;
  if (typeof r.invoice_number !== "string" || r.invoice_number.trim() === "") return null;
  const version = wholeNumber(r.version, 1, 1_000_000);
  const creditDays = wholeNumber(r.credit_days, 0, 365);
  const proposedAt = timestamp(r.proposed_at);
  if (version === null || creditDays === null || proposedAt === null) return null;
  if (r.approval_state !== "pending" && r.approval_state !== "approved") return null;
  if (typeof r.is_current !== "boolean") return null;

  const proposalReason = nullableText(r.proposal_reason);
  const proposalEvidence = nullableText(r.proposal_evidence_reference);
  const approvalReason = nullableText(r.approval_reason);
  const approvalEvidence = nullableText(r.approval_evidence_reference);
  if ([proposalReason, proposalEvidence, approvalReason, approvalEvidence].includes(undefined)) return null;

  let approvedBy: string | null = null;
  let approvedAt: string | null = null;
  if (r.approval_state === "approved") {
    // An approved row must carry its approver and time; a pending row must carry none. Anything else is inconsistent.
    if (!isUuid(r.approved_by)) return null;
    approvedAt = timestamp(r.approved_at);
    if (approvedAt === null) return null;
    approvedBy = r.approved_by;
  } else if (r.approved_by !== null || r.approved_at !== null || approvalReason !== null || approvalEvidence !== null) {
    return null;
  }

  return {
    proposalId: r.proposal_id,
    companyId: r.company_id,
    finalInvoiceId: r.final_invoice_id,
    invoiceNumber: r.invoice_number,
    commercialVersionId: r.commercial_version_id,
    version,
    creditDays,
    proposedBy: r.proposed_by,
    proposedAt,
    proposalReason: proposalReason ?? null,
    proposalEvidenceReference: proposalEvidence ?? null,
    approvedBy,
    approvedAt,
    approvalReason: approvalReason ?? null,
    approvalEvidenceReference: approvalEvidence ?? null,
    approvalState: r.approval_state,
    isCurrent: r.is_current,
  };
}

/** One page. Any malformed row fails the page closed: a partial list could hide a pending or superseded proposal. */
export async function listFinalInvoiceCreditTermsPage(client: CoreRpcClient, query: CreditTermsQuery): Promise<CreditTermsPage> {
  const limit = query.limit ?? 50;
  const finalInvoiceId = query.finalInvoiceId ?? null;
  const proposalId = query.proposalId ?? null;
  const afterProposalId = query.afterProposalId ?? null;
  if (!isUuid(query.companyId)) return { ok: false, failure: "scope" };
  for (const id of [finalInvoiceId, proposalId, afterProposalId]) {
    if (id !== null && !isUuid(id)) return { ok: false, failure: "scope" };
  }
  // Mirrors Core's own scope rule so a bad request never reaches the database.
  if (!Number.isInteger(limit) || limit < 1 || limit > CREDIT_TERMS_PAGE_LIMIT || (proposalId !== null && afterProposalId !== null)) {
    return { ok: false, failure: "scope" };
  }

  const { data, error } = await callCoreRpc(client, "list_final_invoice_credit_terms_v1", {
    p_company_id: query.companyId,
    p_final_invoice_id: finalInvoiceId,
    p_proposal_id: proposalId,
    p_after_proposal_id: afterProposalId,
    p_limit: limit,
  });
  if (error) return { ok: false, failure: classify(error) };
  if (!Array.isArray(data) || data.length > limit) return { ok: false, failure: "unknown" };

  const proposals: CreditTermProposal[] = [];
  const seen = new Set<string>();
  for (const raw of data) {
    const proposal = parseProposal(raw, { ...query, finalInvoiceId, proposalId });
    if (!proposal) return { ok: false, failure: "unknown" };
    const key = proposal.proposalId.toLowerCase();
    const previous = proposals.length ? proposals[proposals.length - 1].proposalId.toLowerCase() : afterProposalId?.toLowerCase() ?? null;
    // Core orders by proposal id; a repeat or a non-advancing id means the page is not trustworthy.
    if (seen.has(key) || (previous !== null && key <= previous)) return { ok: false, failure: "unknown" };
    seen.add(key);
    proposals.push(proposal);
  }
  const full = data.length === limit;
  return { ok: true, proposals, nextAfterProposalId: full ? proposals[proposals.length - 1].proposalId : null };
}

/** All proposals for a company (optionally one invoice), bounded; truncation is reported, never hidden. */
export async function listFinalInvoiceCreditTerms(
  client: CoreRpcClient,
  query: { companyId: string; finalInvoiceId?: string | null },
): Promise<CreditTermsList> {
  const proposals: CreditTermProposal[] = [];
  let after: string | null = null;
  for (let page = 0; page < CREDIT_TERMS_MAX_PAGES; page += 1) {
    const result = await listFinalInvoiceCreditTermsPage(client, {
      companyId: query.companyId,
      finalInvoiceId: query.finalInvoiceId ?? null,
      afterProposalId: after,
      limit: CREDIT_TERMS_PAGE_LIMIT,
    });
    if (result.ok === false) return result;
    proposals.push(...result.proposals);
    if (result.nextAfterProposalId === null) return { ok: true, proposals, truncated: false };
    after = result.nextAfterProposalId;
  }
  return { ok: true, proposals, truncated: true };
}

/** Exact-ID fresh readback: the one authoritative way to confirm what Core holds for a proposal. */
export async function readbackCreditTermProposal(
  client: CoreRpcClient,
  companyId: string,
  proposalId: string,
): Promise<{ ok: true; proposal: CreditTermProposal | null } | { ok: false; failure: CreditTermsFailure }> {
  const result = await listFinalInvoiceCreditTermsPage(client, { companyId, proposalId, limit: 1 });
  if (result.ok === false) return result;
  return { ok: true, proposal: result.proposals[0] ?? null };
}

export type CheckerBlocker = "already_approved" | "superseded" | "same_actor" | "not_management";

export interface CheckerReview {
  /** True only when every condition holds. Informational: it never authorizes a mutation; the writer stays revoked. */
  reviewable: boolean;
  blockers: readonly CheckerBlocker[];
}

/**
 * Core's checker rule for a credit-term proposal: pending AND current, an actor independent of the maker, and a
 * management role. A fresh readback is also required before any action and is the caller's job (readbackCreditTermProposal).
 */
export function evaluateCheckerReview(proposal: CreditTermProposal, actor: { actorId: string; isManagement: boolean }): CheckerReview {
  const blockers: CheckerBlocker[] = [];
  if (proposal.approvalState !== "pending") blockers.push("already_approved");
  if (!proposal.isCurrent) blockers.push("superseded");
  if (proposal.proposedBy.toLowerCase() === actor.actorId.toLowerCase()) blockers.push("same_actor");
  if (!actor.isManagement) blockers.push("not_management");
  return { reviewable: blockers.length === 0, blockers };
}

export function describeCheckerBlocker(blocker: CheckerBlocker): string {
  switch (blocker) {
    case "already_approved":
      return "Already approved";
    case "superseded":
      return "Not the current proposal for this invoice";
    case "same_actor":
      return "You proposed this; an independent checker is required";
    case "not_management":
      return "A management role is required to check";
  }
}

export function describeCreditTermsFailure(failure: CreditTermsFailure): string {
  switch (failure) {
    case "unavailable":
      return "Credit-term proposals are not available in this environment yet.";
    case "forbidden":
      return "Credit-term proposals are not available to your account (internal Finance with AAL2 required).";
    case "scope":
      return "The credit-term request was rejected as invalid.";
    case "unknown":
      return "Credit-term proposals could not be read or failed validation. Reload to retry.";
  }
}
