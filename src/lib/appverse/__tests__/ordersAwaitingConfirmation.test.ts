import { describe, expect, it } from "vitest";
import { canConfirmOrders } from "@/lib/appverse/orderConfirmation";
import { fetchOrdersAwaitingConfirmation } from "@/lib/appverse/fetchOrdersAwaitingConfirmation";

type Row = { id: string; order_number: string | null; created_at: string };

function clientFor(rows: Row[], count: number | null, error: unknown = null) {
  const seen: unknown[][] = [];
  const client = {
    from: () => ({
      select: () => ({
        eq: (...args: unknown[]) => {
          seen.push(args);
          return { order: () => ({ limit: async () => ({ data: error ? null : rows, count, error }) }) };
        },
      }),
    }),
  } as never;
  return { client, seen };
}

const row = (n: number): Row => ({ id: `id-${n}`, order_number: `SO-${n}`, created_at: `2026-12-0${n}T00:00:00.000Z` });

describe("fetchOrdersAwaitingConfirmation", () => {
  it("counts submitted orders, names the oldest ones and links to where they are confirmed", async () => {
    const { client, seen } = clientFor([row(1), row(2), row(3)], 17);
    const result = await fetchOrdersAwaitingConfirmation(client);
    expect(seen).toEqual([["status", "submitted"]]);
    expect(result.error).toBeNull();
    expect(result.items).toEqual([
      expect.objectContaining({
        recordLabel: "17 orders waiting to be confirmed",
        reason: "SO-1, SO-2, SO-3 and 14 more",
        openedAt: "2026-12-01T00:00:00.000Z",
        pinned: true,
        primaryAction: { label: "Confirm orders", to: "/admin/order-management?view=confirm" },
      }),
    ]);
  });

  it("uses the singular for one order", async () => {
    const { client } = clientFor([row(1)], 1);
    const [item] = (await fetchOrdersAwaitingConfirmation(client)).items;
    expect(item.recordLabel).toBe("1 order waiting to be confirmed");
    expect(item.reason).toBe("SO-1");
  });

  it("adds nothing when none are waiting", async () => {
    expect(await fetchOrdersAwaitingConfirmation(clientFor([], 0).client)).toEqual({ items: [], error: null });
  });

  it("says so when the read fails", async () => {
    const result = await fetchOrdersAwaitingConfirmation(clientFor([], null, { message: "boom" }).client);
    expect(result.items).toEqual([]);
    expect(result.error).toContain("waiting to be confirmed could not be loaded");
  });

  it("is only for roles that can confirm", () => {
    expect(canConfirmOrders("SALES_EXECUTIVE")).toBe(true);
    expect(canConfirmOrders(" owner ")).toBe(true);
    expect(canConfirmOrders("FINANCE_HEAD")).toBe(false);
    expect(canConfirmOrders(null)).toBe(false);
  });
});
