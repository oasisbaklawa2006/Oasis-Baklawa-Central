import { describe, expect, it, vi } from "vitest";
import { applyOrderHold, decideHold, openFinanceHolds, type FinanceControlEventRow } from "../financeHoldContract";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const event = (id: string, control_kind: string, decision: string, prior_event_id: string | null = null): FinanceControlEventRow => ({
  id, control_kind, decision, prior_event_id, order_id: "order", amount: 10, reason: "check", actor_id: "maker", created_at: "2026-12-24T10:00:00Z",
});
const answering = (data: unknown, error: { code?: string; message?: string } | null = null) => ({ rpc: vi.fn().mockResolvedValue({ data, error }) });

describe("finance hold contract", () => {
  it("lists only holds that are still open", () => {
    const open = openFinanceHolds([
      event("active", "HOLD", "APPLIED"),
      event("released", "HOLD", "APPLIED"),
      event("r1", "RELEASE", "RELEASED", "released"),
      event("waiting", "HOLD", "PENDING"),
      event("asked", "HOLD", "PENDING"),
      event("s1", "SECOND_APPROVAL", "APPROVED", "asked"),
      event("approved", "HOLD", "APPLIED", "asked"),
      event("refused", "HOLD", "PENDING"),
      event("s2", "SECOND_APPROVAL", "REJECTED", "refused"),
    ]);
    expect(open.map((hold) => [hold.id, hold.state])).toEqual([["active", "active"], ["waiting", "pending"], ["approved", "active"]]);
  });

  it("uses Core's real hold function and returns its decision", async () => {
    const client = answering([{ decision: "PENDING", requires_second_approval: true }]);
    const input = { companyId: "c", orderId: "o", amount: 150000, reason: " Cheque bounced ", key: "key-1" };
    expect(await applyOrderHold(client, input)).toBe("PENDING");
    expect(client.rpc).toHaveBeenCalledWith("apply_finance_hold_v1", {
      p_company_id: "c", p_order_id: "o", p_final_invoice_id: null, p_scope: "ORDER", p_amount: 150000, p_reason: "Cheque bounced",
      p_evidence_reference: "central-hold:order:o", p_correlation_id: "key-1", p_idempotency_key: "key-1",
    });
  });

  it("explains the authenticator and second-person refusals", async () => {
    const decide = (message: string) => decideHold(answering(null, { code: "42501", message }), { holdId: "h", approve: true, reason: "Checked", key: "k" });
    await expect(decide("FINANCE_CLEARANCE_AAL2_REQUIRED")).rejects.toThrow("authenticator");
    await expect(decide("FINANCE_SECOND_APPROVAL_MAKER_CHECKER")).rejects.toThrow("cannot decide it");
  });
});
