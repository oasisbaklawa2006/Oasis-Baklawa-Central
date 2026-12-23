import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { createFakeDb } from "@/test/fakeSupabaseWrites";
import AdminFinance from "../AdminFinance";

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof createFakeDb>,
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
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

const returned = {
  id: "ret1", order_id: "o1", product_id: "p1", quantity_returned: 2, status: "pending", reason: "Damaged",
  final_credit_value: 150, admin_approval: true, created_at: "2026-12-01T00:00:00Z",
  product: { name: "Pista Baklawa", base_price: 100 },
  order: { company_id: "c1", company: { business_name: "Sweet Shop" } },
};
const advice = {
  id: "adv1", company_id: "c1", sales_exec_id: null, reason: "Broken", expected_value: 100,
  accompanying_docs: null, created_at: "2026-12-01T00:00:00Z", status: "at_gate",
};
const lost = { data: null, error: { code: "", message: "TypeError: Failed to fetch" } };
const reads = (table: string) => h.db.calls.filter((c) => c.op === "select" && c.table === table).length;

beforeEach(() => {
  vi.clearAllMocks();
  h.db.reset();
  h.db.client.rpc.mockReset();
  h.db.respondWith((call) => {
    if (call.op !== "select") return undefined;
    if (call.table === "order_returns") return { data: [returned] };
    if (call.table === "inward_material_advice") return { data: [advice] };
    if (call.table === "companies") return { data: [{ id: "c1", business_name: "Sweet Shop" }] };
    return undefined;
  });
});

async function executeCredit() {
  render(<MemoryRouter><AdminFinance /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: /Returns Settlement/ }));
  fireEvent.click(await screen.findByRole("button", { name: /Execute Wallet Credit/ }));
}

describe("AdminFinance return credit", () => {
  it("credits and closes the return in one Core call, writing no table itself", async () => {
    h.db.client.rpc.mockResolvedValue({ data: { return_id: "ret1", status: "credited", credit_amount: 150 }, error: null });
    await executeCredit();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("₹150 credited to wallet.", expect.anything()));
    expect(h.db.client.rpc.mock.calls).toEqual([["settle_order_return_v1", { p_return_id: "ret1", p_credit_amount: 150 }]]);
    expect(h.db.writes()).toEqual([]);
  });

  it("shows why Core refused and reports no credit", async () => {
    h.db.client.rpc.mockResolvedValue({ data: null, error: { code: "55000", message: "RETURN_SINGLE_ACTIVE_PI_REQUIRED" } });
    await executeCredit();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("exactly one active proforma invoice")));
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("reloads the returns when the outcome is unknown", async () => {
    h.db.client.rpc.mockResolvedValue(lost);
    await executeCredit();
    const before = reads("order_returns");
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("could not be confirmed"), expect.anything()));
    await waitFor(() => expect(reads("order_returns")).toBeGreaterThan(before));
    expect(h.toast.success).not.toHaveBeenCalled();
  });
});

async function executeSettlement() {
  render(<MemoryRouter><AdminFinance /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: /Returns Scrutiny/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Open Scrutiny" }));
  fireEvent.change(screen.getByDisplayValue("Select fault type..."), { target: { value: "Manufacturing Defect" } });
  fireEvent.change(screen.getByDisplayValue("Select department..."), { target: { value: "Bakery" } });
  fireEvent.change(screen.getByPlaceholderText("Amount to refund to client wallet"), { target: { value: "80" } });
  fireEvent.click(screen.getByRole("button", { name: /Execute Settlement/ }));
}

describe("AdminFinance inward return settlement", () => {
  it("credits and settles in one Core call, leaving the audit entry to Core", async () => {
    h.db.client.rpc.mockResolvedValue({ data: { advice_id: "adv1", status: "settled", settlement_value: 80 }, error: null });
    await executeSettlement();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("₹80 credited to Sweet Shop's wallet.", expect.anything()));
    expect(h.db.client.rpc.mock.calls).toEqual([["settle_inward_advice_v1", {
      p_advice_id: "adv1", p_settlement_value: 80, p_fault_attribution: "Manufacturing Defect", p_fault_department: "Bakery",
    }]]);
    expect(h.db.writes()).toEqual([]);
  });

  it("keeps the form open and reloads the queue when the outcome is unknown", async () => {
    h.db.client.rpc.mockResolvedValue(lost);
    await executeSettlement();
    const before = reads("inward_material_advice");
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("could not be confirmed"), expect.anything()));
    await waitFor(() => expect(reads("inward_material_advice")).toBeGreaterThan(before));
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Execute Settlement/ })).toBeInTheDocument();
  });
});
