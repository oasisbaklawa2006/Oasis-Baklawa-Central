import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { createFakeDb, FakeResult } from "@/test/fakeSupabaseWrites";
import AdminFinance from "../AdminFinance";

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof createFakeDb>,
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  wallet: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", async () => {
  h.db = (await import("@/test/fakeSupabaseWrites")).createFakeDb();
  return { supabase: h.db.client };
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "finance-user" } }) }));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/components/admin/StagedCommercialPolicyPanel", () => ({
  StagedCommercialPolicyPanel: () => null,
  financeCompanyOptions: () => [],
}));
vi.mock("@/components/admin/LedgerDisputesPanel", () => ({ LedgerDisputesPanel: () => null }));
vi.mock("@/lib/order-authority/creditWalletAuthorityClient", async (original) => ({
  ...(await original<object>()),
  resolveCreditBinding: async () => ({ piId: "pi", commercialVersionId: "cv" }),
  recordWalletEntry: h.wallet,
}));

const returned = {
  id: "ret1", order_id: "o1", product_id: "p1", quantity_returned: 2, status: "pending", reason: "Damaged",
  final_credit_value: 150, admin_approval: true, created_at: "2026-12-01T00:00:00Z",
  product: { name: "Pista Baklawa", base_price: 100 },
  order: { company_id: "c1", company: { business_name: "Sweet Shop" } },
};
let returnWrites: FakeResult[];
let auditWrite: FakeResult;

beforeEach(() => {
  vi.clearAllMocks();
  h.db.reset();
  h.wallet.mockResolvedValue({ balance: 500 });
  returnWrites = [{ data: [{ id: "ret1" }] }, { data: [{ id: "ret1" }] }];
  auditWrite = {};
  h.db.respondWith((call) => {
    if (call.table === "order_returns") return call.op === "select" ? { data: [returned] } : returnWrites.shift();
    if (call.table === "audit_logs") return auditWrite;
    return undefined;
  });
});

async function executeCredit() {
  render(<MemoryRouter><AdminFinance /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: /Returns Settlement/ }));
  fireEvent.click(await screen.findByRole("button", { name: /Execute Wallet Credit/ }));
}

describe("AdminFinance return credit", () => {
  it("moves no money when the return record cannot be updated", async () => {
    returnWrites = [{ data: [] }];
    await executeCredit();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("This return could not be updated, so no further wallet credit was attempted."));
    expect(h.wallet).not.toHaveBeenCalled();
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("closes the return with a status Core accepts", async () => {
    await executeCredit();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    expect(h.db.writes("order_returns")[1].payload).toEqual({ final_credit_value: 150, status: "credited" });
    expect(h.toast.warning).not.toHaveBeenCalled();
  });

  it("reports a credit that was not closed, and refuses a different amount on retry", async () => {
    returnWrites = [{ data: [{ id: "ret1" }] }, { data: [] }];
    await executeCredit();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("the return was not closed")));
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(h.db.writes("audit_logs")).toEqual([]);

    fireEvent.change(screen.getByPlaceholderText("Enter credit amount"), { target: { value: "200" } });
    fireEvent.click(await screen.findByRole("button", { name: /Execute Wallet Credit/ }));
    await waitFor(() => expect(h.toast.error).toHaveBeenLastCalledWith(expect.stringContaining("already credited")));
    expect(h.wallet).toHaveBeenCalledTimes(1);
  });

  it("warns when only the audit entry failed", async () => {
    auditWrite = { data: null, error: { message: "denied" } };
    await executeCredit();
    await waitFor(() => expect(h.toast.warning).toHaveBeenCalledWith(expect.stringContaining("audit entry was not saved")));
  });
});
