import { describe, expect, it, vi } from "vitest";
import { buildCmdPressureFeed } from "@/lib/live-feeds/cmdPressureFeed";
import { projectCmdQueuePressure } from "@/lib/work-queues/cmdQueuePressure";
import { fetchCoreFinance255CollectionsSnapshot } from "@/lib/management-reporting/coreFinance255ReadClient";
import { createSupabaseSearchIndexRepository } from "@/lib/operational-search/supabaseSearchIndexRepository";
import { projectEntityNode } from "@/lib/entity-graph/entityProjection";

const h = vi.hoisted(() => ({ paymentFactsError: new Set<string>() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      let order = "";
      const c: Record<string, unknown> = {};
      for (const m of ["select", "in", "order"]) c[m] = () => c;
      c.eq = (_: string, v: string) => ((order = v), c);
      c.limit = async () => ({ data: [{ id: `pi-${order}` }], error: null });
      return c;
    },
    rpc: async (_: string, { p_pi_id }: { p_pi_id: string }) =>
      h.paymentFactsError.has(p_pi_id)
        ? { data: null, error: { message: "denied" } }
        : { data: { remaining_commercial_amount: 0, payments: [{ verified_at: "2026-12-05T00:00:00Z", verified_amount: 100 }] }, error: null },
  },
}));

const order = (patch: Record<string, unknown>) => ({
  id: "o1", status: "confirmed", payment_status: "paid", advance_paid: 0, advance_required: 0,
  created_at: "2026-12-01T00:00:00Z", sales_order_value: 0, dispatch_urgency: null, company_id: null,
  company_name: "A", company_status: null, needs_clarification: false, is_duplicate: false,
  has_complaint: false, min_confidence: null, ...patch,
});
const ctx = (orders: ReturnType<typeof order>[], orderQueryError: string | null = null) =>
  ({ orders, loadedAt: "2026-12-30T00:00:00Z", orderQueryError, scanAnomalyCount: null, reservationRiskCount: null });

describe("root blocker comes from real orders only", () => {
  it("names no blocker when no order is on finance hold", () => {
    expect(buildCmdPressureFeed(ctx([order({})])).unifiedRootBlocker).toBeNull();
  });
  it("names no blocker when the order read failed", () => {
    expect(buildCmdPressureFeed(ctx([], "boom")).unifiedRootBlocker).toBeNull();
  });
  it("names finance when an order is on finance hold", () => {
    const feed = buildCmdPressureFeed(ctx([order({ advance_required: 500, payment_status: "unpaid" })]));
    expect(feed.unifiedRootBlocker).toMatch(/finance/i);
  });
  it("names no blocker from zero counts", () => {
    const p = projectCmdQueuePressure({ financeHoldCount: 0, dispatchPanicCount: 0, triageReviewCount: 0, scanAnomalyCount: null, reservationRiskCount: null });
    expect(p.unifiedRootBlocker).toBeNull();
    expect(p.financeToDispatchRisk).toBe(false);
  });
});

describe("recovered in period", () => {
  const read = () => fetchCoreFinance255CollectionsSnapshot({
    unpaidOrderIds: [], recoveryOrderIds: ["a", "b"],
    periodStartIso: "2026-12-01T00:00:00Z", periodEndIso: "2026-12-31T00:00:00Z",
  });
  it("is complete when every order was read", async () => {
    h.paymentFactsError.clear();
    expect((await read()).recoveredInPeriodAvailable).toBe(true);
  });
  it("is not presented as complete when one read failed", async () => {
    h.paymentFactsError.add("pi-b");
    const snap = await read();
    expect(snap.recoveredInPeriodAvailable).toBe(false);
    expect(snap.recoveredInPeriodBlocker).toMatch(/partial.*1 of 2/i);
  });
});

it("reports a missing search index as a failure, not as no matches", async () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "order", "limit", "in", "eq", "gte", "lte", "overlaps"]) q[m] = () => q;
  q.then = (ok: (v: unknown) => unknown) => ok({ data: null, error: { code: "42P01", message: "operational_search_index missing" } });
  const repo = createSupabaseSearchIndexRepository({ from: () => q } as never);
  await expect(repo.searchOperationalIndex({ text: "SO-1", limit: 10 }, { role: "SUPER_ADMIN", departments: [], canViewConfidential: true, canViewRestricted: true })).rejects.toThrow(/unavailable/i);
});

it("does not call a record ready when readiness was never checked", () => {
  const node = projectEntityNode({ ref: { type: "invoice", id: "i1" }, label: "Invoice" } as never);
  expect(node.readiness.summary).toBe("Readiness not checked");
});
