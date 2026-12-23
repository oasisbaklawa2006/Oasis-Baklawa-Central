import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/order-priority-owner-sla/orderPriorityOwnerSlaClient", () => ({
  fetchOrderPriorityOwnerSlaFactsBatch: vi.fn(),
}));

import { fetchOrderPriorityOwnerSlaFactsBatch } from "@/lib/order-priority-owner-sla/orderPriorityOwnerSlaClient";
import {
  fetchOrderDispatchAttentionItems,
  TRIAGE_PRODUCER_UNAVAILABLE,
} from "@/lib/appverse/fetchOrderDispatchAttentionItems";

describe("fetchOrderDispatchAttentionItems", () => {
  beforeEach(() => {
    vi.mocked(fetchOrderPriorityOwnerSlaFactsBatch).mockReset();
  });

  it("returns no error when there are no actionable orders", async () => {
    const client = {
      from: () => ({
        select: () => ({
          not: () => ({
            order: () => ({
              limit: async () => ({ data: [], error: null }),
            }),
          }),
        }),
      }),
    } as never;

    const result = await fetchOrderDispatchAttentionItems(client);
    expect(result.items).toEqual([]);
    expect(result.error).toBeNull();
    expect(TRIAGE_PRODUCER_UNAVAILABLE).toContain("ops_triage_items");
  });

  it("returns no error on the success path when dispatch items are mapped", async () => {
    vi.mocked(fetchOrderPriorityOwnerSlaFactsBatch).mockResolvedValue(new Map());

    const client = {
      from: () => ({
        select: () => ({
          not: () => ({
            order: () => ({
              limit: async () => ({
                data: [{ id: "ord-1", order_number: "SO-1", created_at: "2026-01-01T00:00:00.000Z" }],
                error: null,
              }),
            }),
          }),
        }),
      }),
    } as never;

    const result = await fetchOrderDispatchAttentionItems(client);
    expect(result.error).toBeNull();
    expect(Array.isArray(result.items)).toBe(true);
  });
});