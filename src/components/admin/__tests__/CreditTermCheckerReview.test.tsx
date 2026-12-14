import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { CreditTermCheckerReview } from "../CreditTermCheckerReview";
import type { CoreRpcClient } from "@/lib/core-contracts/coreRpc";

const COMPANY = "11111111-1111-4111-8111-111111111111";
const INVOICE = "22222222-2222-4222-8222-222222222222";
const MAKER = "33333333-3333-4333-8333-333333333333";
const CHECKER = "44444444-4444-4444-8444-444444444444";
const pid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const row = (n: number, extra: Record<string, unknown> = {}) => ({
  proposal_id: pid(n), company_id: COMPANY, final_invoice_id: INVOICE, invoice_number: `INV-${n}`, commercial_version_id: pid(900), version: n, credit_days: 30,
  proposed_by: MAKER, proposed_at: "2026-12-10T10:00:00Z", proposal_reason: null, proposal_evidence_reference: null, approved_by: null, approved_at: null,
  approval_reason: null, approval_evidence_reference: null, approval_state: "pending", is_current: true, ...extra,
});
const client = (result: { data?: unknown; error?: { code?: string; message?: string } | null }) =>
  ({ rpc: vi.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null }) }) as unknown as CoreRpcClient & { rpc: ReturnType<typeof vi.fn> };

describe("CreditTermCheckerReview (WA-05 visibility)", () => {
  it("keeps the approval-held note and offers no approve control", async () => {
    const c = client({ data: [row(1)] });
    render(<CreditTermCheckerReview companyId={COMPANY} actorId={CHECKER} isManagement client={c} />);
    expect(screen.getByTestId("credit-term-approval-held")).toHaveTextContent("No manual proposal-ID approval or inferred credit sanction is permitted.");
    await screen.findByTestId("credit-term-proposal");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(c.rpc.mock.calls.every(([name]) => name === "list_final_invoice_credit_terms_v1")).toBe(true);
  });

  it("shows maker independence and blockers per proposal", async () => {
    const c = client({ data: [row(1), row(2, { proposed_by: CHECKER }), row(3, { is_current: false }), row(4, { approval_state: "approved", approved_by: CHECKER, approved_at: "2026-12-10T11:00:00Z" })] });
    render(<CreditTermCheckerReview companyId={COMPANY} actorId={CHECKER} isManagement client={c} />);
    const rows = await screen.findAllByTestId("credit-term-proposal");
    const results = screen.getAllByTestId("credit-term-review-result").map(el => el.textContent);
    expect(rows).toHaveLength(4);
    expect(results[0]).toMatch(/Eligible for independent check once Core approval is activated/);
    expect(results[1]).toMatch(/You proposed this/);
    expect(results[2]).toMatch(/Not the current proposal/);
    expect(results[3]).toMatch(/Already approved/);
    expect(rows[1]).toHaveTextContent("Proposed by you");
  });

  it("states a management-role blocker for non-management actors", async () => {
    render(<CreditTermCheckerReview companyId={COMPANY} actorId={CHECKER} isManagement={false} client={client({ data: [row(1)] })} />);
    expect(await screen.findByTestId("credit-term-review-result")).toHaveTextContent("management role is required");
  });

  it("fails honestly when Core is unavailable, forbidden, or returns a bad row, and for an empty company", async () => {
    const cases: Array<[Parameters<typeof client>[0], RegExp]> = [
      [{ error: { code: "PGRST202", message: "Could not find the function public.list_final_invoice_credit_terms_v1" } }, /not available in this environment yet/],
      [{ error: { code: "42501", message: "CREDIT_TERM_READ_FORBIDDEN" } }, /not available to your account/],
      [{ data: [row(1, { company_id: "55555555-5555-4555-8555-555555555555" })] }, /could not be read or failed validation/],
    ];
    for (const [result, text] of cases) {
      const { unmount } = render(<CreditTermCheckerReview companyId={COMPANY} actorId={CHECKER} isManagement client={client(result)} />);
      expect(await screen.findByTestId("credit-term-read-failed")).toHaveTextContent(text);
      expect(screen.queryByTestId("credit-term-proposal")).not.toBeInTheDocument();
      unmount();
    }
    render(<CreditTermCheckerReview companyId={COMPANY} actorId={CHECKER} isManagement client={client({ data: [] })} />);
    await waitFor(() => expect(screen.getByTestId("credit-term-empty")).toBeInTheDocument());
  });

  it("says more proposals MAY exist when the read limit is reached", async () => {
    const page = (n: number) => Array.from({ length: 100 }, (_, i) => row(n * 100 + i + 1));
    const rpc = vi.fn();
    for (let n = 0; n < 5; n += 1) rpc.mockResolvedValueOnce({ data: page(n), error: null });
    render(<CreditTermCheckerReview companyId={COMPANY} actorId={CHECKER} isManagement client={{ rpc } as unknown as CoreRpcClient} />);
    expect(await screen.findByTestId("credit-term-truncated")).toHaveTextContent("Read limit reached; additional proposals may exist.");
  });
});
