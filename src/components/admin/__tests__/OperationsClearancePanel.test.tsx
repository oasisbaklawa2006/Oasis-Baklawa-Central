import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OperationsClearancePanel from "@/components/admin/OperationsClearancePanel";

const h = vi.hoisted(() => ({
  events: [] as Record<string, unknown>[],
  role: "FINANCE_HEAD",
  aal: "aal2",
  decide: vi.fn(),
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "actor-1" }, role: h.role }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
vi.mock("@/lib/order-authority/financeClearanceAuthorityClient", async (actual) => ({
  ...(await actual<typeof import("@/lib/order-authority/financeClearanceAuthorityClient")>()),
  decideFinanceOperationsClearance: h.decide,
}));
vi.mock("@/integrations/supabase/client", () => {
  const events = () => {
    const chain = { select: () => chain, eq: () => chain, order: () => chain, range: async () => ({ data: h.events, error: null }) };
    return chain;
  };
  const orders = () => ({ select: () => ({ in: async () => ({ data: [{ id: "o1", order_number: "SO-1" }, { id: "o2", order_number: "SO-2" }], error: null }) }) });
  return {
    supabase: {
      from: (table: string) => (table === "orders" ? orders() : events()),
      auth: { mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: h.aal } }) } },
    },
  };
});

const event = (id: string, order: string, decision: string) => ({
  id, order_id: order, decision, proforma_invoice_id: `pi-${order}`, commercial_version_id: `cv-${order}`,
  created_at: "2027-01-01T00:00:00Z", reason: "ok",
});

const show = () => render(<MemoryRouter><OperationsClearancePanel /></MemoryRouter>);

describe("OperationsClearancePanel", () => {
  beforeEach(() => {
    h.role = "FINANCE_HEAD";
    h.aal = "aal2";
    h.decide.mockReset().mockResolvedValue({ decision: "REVOKED" });
    // newest first: o2's grant was already withdrawn
    h.events = [event("e3", "o2", "REVOKED"), event("e2", "o2", "GRANTED"), event("e1", "o1", "GRANTED")];
  });

  it("lists only clearances still in force", async () => {
    show();
    expect(await screen.findByText("SO-1")).toBeInTheDocument();
    expect(screen.queryByText("SO-2")).not.toBeInTheDocument();
  });

  it("withdraws the exact grant with the reason given", async () => {
    show();
    fireEvent.change(await screen.findByLabelText("Reason for withdrawing SO-1"), { target: { value: "Cheque bounced" } });
    fireEvent.click(screen.getByRole("button", { name: "Withdraw clearance for SO-1" }));
    await waitFor(() => { expect(h.decide).toHaveBeenCalledTimes(1); });
    expect(h.decide.mock.calls[0][0]).toMatchObject({
      orderId: "o1", piId: "pi-o1", commercialVersionId: "cv-o1", decision: "REVOKED",
      reason: "Cheque bounced", evidenceReference: "finance_clearance_event:e1", actorId: "actor-1",
    });
  });

  it("needs a reason of five characters", async () => {
    show();
    expect(await screen.findByRole("button", { name: "Withdraw clearance for SO-1" })).toBeDisabled();
  });

  it("stays read only without the authenticator code", async () => {
    h.aal = "aal1";
    show();
    expect(await screen.findByText(/needs an authenticator code/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Withdraw clearance/ })).not.toBeInTheDocument();
  });

  it("offers no button to a role Core would refuse", async () => {
    h.role = "OPERATIONS_MANAGER";
    show();
    await screen.findByText("SO-1");
    expect(screen.queryByRole("button", { name: /Withdraw clearance/ })).not.toBeInTheDocument();
  });
});
