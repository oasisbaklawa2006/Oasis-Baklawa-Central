import { beforeEach, describe, expect, it, vi } from "vitest";
import { projectOrderPriorityOwnerSlaFacts } from "@/lib/order-priority-owner-sla/orderPriorityOwnerSlaProjection";

vi.mock("@/lib/order-priority-owner-sla/orderPriorityOwnerSlaClient", () => ({
  fetchOrderPriorityOwnerSlaFactsBatch: vi.fn(),
}));

import { fetchOrderPriorityOwnerSlaFactsBatch } from "@/lib/order-priority-owner-sla/orderPriorityOwnerSlaClient";
import {
  fetchOrderDispatchAttentionItems,
  TRIAGE_PRODUCER_UNAVAILABLE,
} from "@/lib/appverse/fetchOrderDispatchAttentionItems";

const order = { id: "ord-1", order_number: "SO-1", created_at: "2026-01-01T00:00:00.000Z" };
const facts = projectOrderPriorityOwnerSlaFacts({
  orderId: order.id,
  dispatchUrgency: "panic",
  commercialPromisedDispatchDate: "2026-01-02",
}, "2026-01-03T00:00:00.000Z");

function clientFor(rows: typeof order[], count: number | null = rows.length) {
  return {
    from: () => ({
      select: () => ({
        not: () => ({
          order: () => ({
            limit: async () => ({ data: rows, count, error: null }),
          }),
        }),
      }),
    }),
  } as never;
}

describe("fetchOrderDispatchAttentionItems", () => {
  beforeEach(() => {
    vi.mocked(fetchOrderPriorityOwnerSlaFactsBatch).mockReset();
  });

  it("returns no error when there are no actionable orders", async () => {
    const result = await fetchOrderDispatchAttentionItems(clientFor([]));
    expect(result.items).toEqual([]);
    expect(result.error).toBeNull();
    expect(TRIAGE_PRODUCER_UNAVAILABLE).toContain("ops_triage_items");
  });

  it("maps a panic/breached order with its original metadata without an availability warning", async () => {
    vi.mocked(fetchOrderPriorityOwnerSlaFactsBatch).mockResolvedValue(new Map([[order.id, facts]]));
    const result = await fetchOrderDispatchAttentionItems(clientFor([order]));
    expect(result.error).toBeNull();
    expect(result.items).toEqual([expect.objectContaining({
      id: "order-dispatch:ord-1",
      recordLabel: "SO-1",
      kind: "dispatch_exception",
      openedAt: order.created_at,
      hardStop: true,
      slaBreached: true,
      dueAt: "2026-01-02",
      primaryAction: { label: "Open order", to: "/admin/order-management?orderId=ord-1" },
    })]);
  });

  it("retains mapped warnings while reporting failed commercial reads", async () => {
    vi.mocked(fetchOrderPriorityOwnerSlaFactsBatch).mockImplementation(async (_ids, _now, onUnavailable) => {
      onUnavailable?.();
      return new Map([[order.id, facts]]);
    });
    const result = await fetchOrderDispatchAttentionItems(clientFor([order]));
    expect(result.items).toHaveLength(1);
    expect(result.error).toContain("Commercial dispatch dates could not be read");
  });

  it("reports a truncated read even when it still maps a warning", async () => {
    vi.mocked(fetchOrderPriorityOwnerSlaFactsBatch).mockResolvedValue(new Map([[order.id, facts]]));
    const result = await fetchOrderDispatchAttentionItems(clientFor([order], 1001));
    expect(result.items).toHaveLength(1);
    expect(result.error).toContain("Dispatch order read is incomplete");
  });

  it("reports missing projections without treating the strip as clear", async () => {
    vi.mocked(fetchOrderPriorityOwnerSlaFactsBatch).mockResolvedValue(new Map());
    const result = await fetchOrderDispatchAttentionItems(clientFor([order]));
    expect(result.items).toEqual([]);
    expect(result.error).toContain("Some orders could not be projected");
  });
});
