import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Sales saves must never look successful when the database changed nothing. */

type Result = { data: unknown; error: { message: string } | null };

const h = vi.hoisted(() => ({
  rows: {} as Record<string, unknown[]>,
  updateResult: { data: [], error: null } as { data: unknown; error: { message: string } | null },
  updates: [] as Array<{ table: string; values: unknown; asked: string | null }>,
  inserts: [] as Array<{ table: string; values: unknown }>,
  toast: vi.fn(),
  sonner: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string) => {
    let result: () => Result = () => ({ data: new Map(Object.entries(h.rows)).get(table) ?? [], error: null });
    let update: (typeof h.updates)[number] | null = null;
    const self = () => c;
    const c: Record<string, unknown> = { eq: self, in: self, not: self, lte: self, order: self, limit: self };
    c.select = (columns: string) => {
      if (update) update.asked = columns;
      return c;
    };
    c.single = () => c;
    c.update = (values: unknown) => {
      update = { table, values, asked: null };
      h.updates.push(update);
      result = () => h.updateResult;
      return c;
    };
    c.insert = (values: unknown) => {
      h.inserts.push({ table, values });
      result = () => ({ data: { id: "new-1" }, error: null });
      return c;
    };
    c.then = (resolve: (v: Result) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject);
    return c;
  };
  return { supabase: { from: chain } };
});
vi.mock("@/hooks/use-toast", () => ({ toast: h.toast, useToast: () => ({ toast: h.toast }) }));
vi.mock("sonner", () => ({ toast: h.sonner }));
vi.mock("../crm-lite/SalesCrmAssistPanel", () => ({ default: () => null }));
vi.mock("../crm-lite/SalesSupportEscalationDialog", () => ({ default: () => null }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "admin-1" } }) }));
vi.mock("@/components/CreditRequestModal", () => ({ default: () => null }));
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children: React.ReactNode }) => (
    <select value={value} onChange={(e) => { onValueChange(e.target.value); }}>
      <option value="" />
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>,
}));

import InwardAdviceModal from "../InwardAdviceModal";
import SalesCrmLiteWorkspace from "../crm-lite/SalesCrmLiteWorkspace";

const company = { id: "c-1", business_name: "Test Traders" };

beforeEach(() => {
  h.updates.length = 0;
  h.inserts.length = 0;
  h.toast.mockReset();
  h.sonner.success.mockReset();
  h.sonner.error.mockReset();
  h.rows = {
    client_interactions: [
      { id: "i-1", company_id: "c-1", interaction_type: "call", notes: "Call back", outcome: null, follow_up_date: "2026-01-01", created_at: "2026-01-01T00:00:00Z", executive_id: "u-1" },
    ],
  };
});
afterEach(cleanup);

const openWorkspace = async () => {
  render(<SalesCrmLiteWorkspace userId="u-1" companies={[company] as never} initialTab={"followups"} />);
};

describe("CRM follow-ups", () => {
  it.each([
    [/snooze/i, "Snooze failed"],
    [/mark done/i, "Could not dismiss follow-up"],
  ])("%s reports a refusal that changed no row", async (button, title) => {
    h.updateResult = { data: [], error: null };
    await openWorkspace();
    fireEvent.click((await screen.findAllByRole("button", { name: button }))[0]);
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title, variant: "destructive" })));
    expect(h.updates[0]).toMatchObject({ table: "client_interactions", asked: "id" });
  });

  it("stays quiet when the follow-up was moved", async () => {
    h.updateResult = { data: [{ id: "i-1" }], error: null };
    await openWorkspace();
    fireEvent.click((await screen.findAllByRole("button", { name: /snooze/i }))[0]);
    await waitFor(() => expect(h.updates).toHaveLength(1));
    expect(h.updates[0].values).toEqual({ follow_up_date: "2026-01-08" });
    expect(h.toast).not.toHaveBeenCalled();
  });
});

describe("Inward advice", () => {
  it("saves a return with the type Core accepts", async () => {
    render(<InwardAdviceModal open onOpenChange={() => {}} companies={[company]} products={[{ id: "p-1", name: "Tray" }]} userId="u-1" />);
    const [client, reason, product] = screen.getAllByRole("combobox");
    fireEvent.change(client, { target: { value: "c-1" } });
    fireEvent.change(reason, { target: { value: "Quality Issue" } });
    fireEvent.change(product, { target: { value: "p-1" } });
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));
    await waitFor(() => expect(h.sonner.success).toHaveBeenCalled());
    expect(h.inserts[0]).toMatchObject({ table: "inward_material_advice", values: { type: "sales_return", status: "expected", sales_exec_id: "u-1" } });
    // Core refuses an audit entry whose actor is not the signed-in account.
    expect(h.inserts.find((i) => i.table === "audit_logs")?.values).toMatchObject({ actor_id: "admin-1" });
  });
});
