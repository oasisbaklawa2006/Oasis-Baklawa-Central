import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), facts: vi.fn(), rows: {} as Record<string, unknown[]> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: h.rpc,
    from: (table: string) => {
      const query = Object.assign(Promise.resolve({ data: new Map(Object.entries(h.rows)).get(table) ?? [], error: null }), { select: () => query, in: () => query, order: () => query });
      return query;
    },
  },
}));
vi.mock("@/lib/order-authority/financeClearanceAuthorityClient", () => ({ getFinanceOperationsClearanceFacts: h.facts }));

import { createProforma, getOrderFinanceStages, issueProforma } from "../proformaAuthorityClient";

const proforma = (status: string, version = "v2") => ({ id: "p1", order_id: "o1", commercial_version_id: version, status, customer_visible_pi_number: status === "ISSUED" ? "PI-1" : null });

beforeEach(() => {
  h.rpc.mockReset();
  h.facts.mockReset();
  h.rows = { sales_order_commercial_versions: [{ id: "v2", order_id: "o1", version_number: 2 }, { id: "v1", order_id: "o1", version_number: 1 }], sales_order_proforma_invoices: [] };
});
const step = async () => (await getOrderFinanceStages(["o1"])).o1;

describe("getOrderFinanceStages", () => {
  it("says when an older order has no price record", async () => {
    h.rows.sales_order_commercial_versions = [];
    await expect(step()).resolves.toEqual({ step: "no_price_record" });
  });

  it("asks for a new proforma when the only one belongs to earlier prices", async () => {
    h.rows.sales_order_proforma_invoices = [proforma("ISSUED", "v1")];
    await expect(step()).resolves.toEqual({ step: "create_proforma", commercialVersionId: "v2" });
  });

  it("moves from issue, to advance, to release as Core reports it", async () => {
    h.rows.sales_order_proforma_invoices = [proforma("READY_FOR_ISSUE")];
    await expect(step()).resolves.toMatchObject({ step: "issue_proforma" });
    h.rows.sales_order_proforma_invoices = [proforma("ISSUED")];
    h.facts.mockResolvedValue({ eligibleForOperationsClearance: false, requiredAdvance: 500, coveredAmount: 200 });
    await expect(step()).resolves.toMatchObject({ step: "record_advance", required: 500, covered: 200 });
    h.facts.mockResolvedValue({ eligibleForOperationsClearance: true, requiredAdvance: 500, coveredAmount: 500 });
    await expect(step()).resolves.toMatchObject({ step: "release" });
  });
});

describe("proforma writes", () => {
  it("repeats with the same keys, so a lost answer never makes a second proforma", async () => {
    h.rpc.mockResolvedValue({ data: [{ pi_id: "p1", customer_visible_pi_number: "PI-1" }], error: null });
    await createProforma("o1", "v2", "a1");
    await createProforma("o1", "v2", "a1");
    const [first, second] = h.rpc.mock.calls;
    expect(first).toEqual(second);
    await expect(issueProforma("p1", "a1")).resolves.toBe("PI-1");
  });

  it("passes Core's refusal on", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: "AAL2_REQUIRED" } });
    await expect(issueProforma("p1", "a1")).rejects.toThrow("AAL2_REQUIRED");
  });
});
