import { describe, expect, it } from "vitest";
import {
  mapOrderDispatchFactsToAttentionItem,
  mapOrderDispatchFactsToAttentionItems,
  mapOrderDispatchDisplayItems,
  needsDispatchAttention,
  type OrderDispatchAttentionInput,
} from "../orderDispatchAttentionAdapter";
import { canSkipForSession } from "../attentionStrip";
import type { OrderPriorityOwnerSlaFacts } from "@/lib/order-priority-owner-sla/orderPriorityOwnerSlaTypes";

function facts(overrides: Partial<OrderPriorityOwnerSlaFacts> = {}): OrderPriorityOwnerSlaFacts {
  return {
    orderId: "order-1",
    priority: { band: "standard", rank: 50, provenance: "orders_dispatch_urgency", raw: "standard" },
    sla: {
      dueDate: "2026-12-10T00:00:00.000Z",
      promisedDispatchDate: "2026-12-10T00:00:00.000Z",
      requestedDispatchDate: null,
      provenance: "orders_admin_promised",
      overdue: false,
      daysUntilDue: 2,
    },
    owner: { userId: "user-1", displayName: "Priya Nair", slot: "order_handler", provenance: "sales_order_draft" },
    source: { channel: "admin", provenance: "none", wamid: null },
    fetchedAt: "2026-12-08T00:00:00.000Z",
    ...overrides,
  };
}

describe("needsDispatchAttention", () => {
  it("is false for a standard-priority order with no SLA breach", () => {
    expect(needsDispatchAttention({ facts: facts(), triageItemId: "triage-1", orderNumber: null, createdAt: null })).toBe(false);
  });

  it("is true for panic priority even with no SLA breach", () => {
    expect(needsDispatchAttention({ facts: facts({ priority: { band: "panic", rank: 10, provenance: "orders_dispatch_urgency", raw: "panic" } }), triageItemId: "triage-1", orderNumber: null, createdAt: null })).toBe(true);
  });

  it("is true for a standard order once its own SLA is overdue", () => {
    expect(
      needsDispatchAttention(
        { facts: facts({ sla: { ...facts().sla, overdue: true } }), triageItemId: "triage-1", orderNumber: null, createdAt: null },
      ),
    ).toBe(true);
  });
});

describe("mapOrderDispatchFactsToAttentionItem", () => {
  it("maps a panic + overdue order to a hard-stop, SLA-breached AttentionItem", () => {
    const input: OrderDispatchAttentionInput = {
      triageItemId: "triage-2",
      facts: facts({
        priority: { band: "panic", rank: 10, provenance: "orders_dispatch_urgency", raw: "panic" },
        sla: { ...facts().sla, overdue: true },
      }),
      orderNumber: "OB-1042",
      createdAt: "2026-12-01T00:00:00.000Z",
    };
    const item = mapOrderDispatchFactsToAttentionItem(input);
    expect(item?.id).toBe("triage-2");
    expect(item?.triageItemId).toBe("triage-2");
    expect(item?.kind).toBe("dispatch_exception");
    expect(item?.recordLabel).toBe("OB-1042");
    expect(item?.hardStop).toBe(true);
    expect(item?.slaBreached).toBe(true);
    expect(item?.accountableOwnerId).toBe("user-1");
    expect(item?.accountableOwnerLabel).toBe("Priya Nair");
    expect(item?.openedAt).toBe("2026-12-01T00:00:00.000Z");
    expect(item?.primaryAction).toEqual({ label: "Open order", to: "/admin/order-management?orderId=order-1" });
    expect(item?.reason).toBe("Panic dispatch priority · Dispatch SLA breached");
  });

  it("falls back to a readable record label and Unassigned owner when neither is on file", () => {
    const item = mapOrderDispatchFactsToAttentionItem({
      triageItemId: "triage-2",
      facts: facts({
        priority: { band: "panic", rank: 10, provenance: "orders_dispatch_urgency", raw: "panic" },
        owner: { userId: null, displayName: null, slot: "unassigned", provenance: "none" },
      }),
      orderNumber: null,
      createdAt: null,
    });
    expect(item?.recordLabel).toBe(`Order ${"order-1".slice(0, 8)}`);
    expect(item?.accountableOwnerId).toBe("unassigned");
    expect(item?.accountableOwnerLabel).toBe("Unassigned");
  });

  it("falls back openedAt to fetchedAt when the order has no createdAt", () => {
    const item = mapOrderDispatchFactsToAttentionItem({
      triageItemId: "triage-3",
      facts: facts({ fetchedAt: "2026-12-05T00:00:00.000Z", sla: { ...facts().sla, overdue: true } }),
      orderNumber: "OB-2",
      createdAt: null,
    });
    expect(item?.openedAt).toBe("2026-12-05T00:00:00.000Z");
  });

  it("fails closed when no Core producer ID is supplied", () => {
    expect(mapOrderDispatchFactsToAttentionItem({
      facts: facts({ priority: { band: "panic", rank: 10, provenance: "orders_dispatch_urgency", raw: "panic" } }),
      triageItemId: null,
      orderNumber: "OB-9",
      createdAt: null,
    })).toBeNull();
  });
});

describe("mapOrderDispatchFactsToAttentionItems", () => {
  it("drops orders that need no dispatch attention and keeps the rest", () => {
    const items = mapOrderDispatchFactsToAttentionItems([
      { facts: facts({ orderId: "a" }), triageItemId: null, orderNumber: "A", createdAt: null },
      {
        facts: facts({ orderId: "b", sla: { ...facts().sla, overdue: true } }),
        triageItemId: "triage-b",
        orderNumber: "B",
        createdAt: null,
      },
    ]);
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe("triage-b");
  });
});

describe("order-only warnings remain separate from Core producer records", () => {
  it("preserves panic and breached warnings without granting a persistent snooze identity", () => {
    const items = mapOrderDispatchDisplayItems([
      { facts: facts(), orderNumber: null, createdAt: null },
      { facts: facts({ orderId: "panic", priority: { ...facts().priority, band: "panic" } }), orderNumber: null, createdAt: null },
      { facts: facts({ orderId: "breach", sla: { ...facts().sla, overdue: true } }), orderNumber: null, createdAt: null },
    ]);
    expect(items.map(item => item.id)).toEqual(["order-dispatch:panic", "order-dispatch:breach"]);
    for (const item of items) {
      expect(item.triageItemId).toBeUndefined();
      expect(canSkipForSession(item)).toBe(false);
    }
  });
});
