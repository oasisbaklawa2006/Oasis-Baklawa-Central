import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { loadAllOrderEvents, TIMELINE_MAX_EVENTS, TIMELINE_PAGE_SIZE } from "../useCustomerTimelinePreview";

/** Fake PostgREST builder over `total` ordered rows; records ranges and ordering. */
function fakeDb(total: number, opts: { failAtFrom?: number } = {}) {
  const ranges: Array<[number, number]> = [];
  const orders: string[] = [];
  const db = {
    from: () => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      q.order = (col: string, o: { ascending: boolean }) => {
        orders.push(`${col}:${o.ascending ? "asc" : "desc"}`);
        return q;
      };
      q.range = (from: number, to: number) => {
        ranges.push([from, to]);
        if (opts.failAtFrom === from) return Promise.resolve({ data: null, error: { message: "boom" } });
        const rows = [];
        for (let i = from; i <= Math.min(to, total - 1); i += 1) rows.push({ id: String(i) });
        return Promise.resolve({ data: rows, error: null });
      };
      return q;
    },
  } as unknown as SupabaseClient;
  return { db, ranges, orders };
}

describe("loadAllOrderEvents", () => {
  const P = TIMELINE_PAGE_SIZE;

  it.each([
    [0, 1],
    [P - 1, 1],
    [P, 2], // exactly at the page size: one more request proves nothing was cut
    [P + 1, 2],
    [P * 3, 4],
  ])("returns all %i events in %i request(s) (below / at / above the page limit)", async (total, requests) => {
    const { db, ranges } = fakeDb(total);
    const rows = await loadAllOrderEvents(db, "order-1");
    expect(rows).toHaveLength(total);
    expect(rows.map((r) => r.id)).toEqual(Array.from({ length: total }, (_, i) => String(i)));
    expect(ranges).toHaveLength(requests);
  });

  it("orders chronologically with a deterministic id tie-break", async () => {
    const { db, orders } = fakeDb(3);
    await loadAllOrderEvents(db, "order-1");
    expect(orders).toEqual(["created_at:asc", "id:asc"]);
  });

  it("fails loudly instead of returning a truncated history past the ceiling", async () => {
    const { db } = fakeDb(TIMELINE_MAX_EVENTS + 10);
    await expect(loadAllOrderEvents(db, "order-1")).rejects.toThrow(/more than/);
  });

  it("surfaces a page error instead of returning partial rows", async () => {
    const { db } = fakeDb(P * 2, { failAtFrom: P });
    await expect(loadAllOrderEvents(db, "order-1")).rejects.toThrow("boom");
  });
});
