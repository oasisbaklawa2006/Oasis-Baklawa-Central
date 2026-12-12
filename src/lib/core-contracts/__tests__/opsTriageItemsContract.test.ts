import { describe, expect, it, vi } from "vitest";
import type { CoreRpcClient } from "../coreRpc";
import { describeTriageItemsFailure, listMyTriageItems, orderTriageItems, TRIAGE_ITEMS_MAX_PAGES, TRIAGE_ITEMS_PAGE_LIMIT } from "../opsTriageItemsContract";

const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const row = (n: number, extra: Record<string, unknown> = {}) => ({ item_id: id(n), source_key: "producer.a", owner_id: OWNER, hard_stop: false, ...extra });

function client(...results: Array<{ data?: unknown; error?: { code?: string; message?: string } | null }>) {
  const rpc = vi.fn();
  for (const r of results) rpc.mockResolvedValueOnce({ data: r.data ?? null, error: r.error ?? null });
  return { rpc } as unknown as CoreRpcClient & { rpc: ReturnType<typeof vi.fn> };
}

describe("WA-01 triage items contract (Core #689)", () => {
  it("reads with the exact Core signature and returns validated rows", async () => {
    const c = client({ data: [row(1), row(2, { hard_stop: true })] });
    const result = await listMyTriageItems(c, OWNER);
    expect(c.rpc).toHaveBeenCalledWith("list_my_ops_triage_items_v1", { p_after_item_id: null, p_limit: TRIAGE_ITEMS_PAGE_LIMIT });
    expect(result).toEqual({ ok: true, truncated: false, items: [
      { itemId: id(1), sourceKey: "producer.a", ownerId: OWNER, hardStop: false },
      { itemId: id(2), sourceKey: "producer.a", ownerId: OWNER, hardStop: true },
    ] });
  });

  it("fails the whole read closed on a foreign owner, bad flag, empty source key, or extra-large page", async () => {
    for (const bad of [row(2, { owner_id: id(9) }), row(2, { hard_stop: "yes" }), row(2, { source_key: "  " }), row(2, { item_id: "nope" }), null]) {
      expect(await listMyTriageItems(client({ data: [row(1), bad] }), OWNER)).toEqual({ ok: false, failure: "unknown" });
    }
    expect(await listMyTriageItems(client({ data: Array.from({ length: TRIAGE_ITEMS_PAGE_LIMIT + 1 }, (_, i) => row(i + 1)) }), OWNER)).toEqual({ ok: false, failure: "unknown" });
    expect(await listMyTriageItems(client({ data: { not: "array" } }), OWNER)).toEqual({ ok: false, failure: "unknown" });
  });

  it("fails closed on duplicate or non-ascending rows", async () => {
    expect(await listMyTriageItems(client({ data: [row(2), row(2)] }), OWNER)).toEqual({ ok: false, failure: "unknown" });
    expect(await listMyTriageItems(client({ data: [row(3), row(2)] }), OWNER)).toEqual({ ok: false, failure: "unknown" });
  });

  it("classifies Core errors and a missing function as unavailable", async () => {
    expect(await listMyTriageItems(client({ error: { code: "42501", message: "TRIAGE_FORBIDDEN" } }), OWNER)).toEqual({ ok: false, failure: "forbidden" });
    expect(await listMyTriageItems(client({ error: { code: "22023", message: "TRIAGE_READ_LIMIT_INVALID" } }), OWNER)).toEqual({ ok: false, failure: "invalid" });
    expect(await listMyTriageItems(client({ error: { code: "PGRST202", message: "Could not find the function public.list_my_ops_triage_items_v1" } }), OWNER)).toEqual({ ok: false, failure: "unavailable" });
    expect(await listMyTriageItems(client({ error: { code: "XX000", message: "boom" } }), OWNER)).toEqual({ ok: false, failure: "unknown" });
  });

  it("rejects a non-uuid expected owner without calling Core", async () => {
    const c = client({ data: [] });
    expect(await listMyTriageItems(c, "not-a-uuid")).toEqual({ ok: false, failure: "forbidden" });
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("pages by keyset until a short page and reports truncation at the page ceiling", async () => {
    const full = Array.from({ length: TRIAGE_ITEMS_PAGE_LIMIT }, (_, i) => row(i + 1));
    const c = client({ data: full }, { data: [row(TRIAGE_ITEMS_PAGE_LIMIT + 1)] });
    const result = await listMyTriageItems(c, OWNER);
    expect(c.rpc.mock.calls[1][1]).toEqual({ p_after_item_id: id(TRIAGE_ITEMS_PAGE_LIMIT), p_limit: TRIAGE_ITEMS_PAGE_LIMIT });
    expect(result.ok && result.items.length).toBe(TRIAGE_ITEMS_PAGE_LIMIT + 1);

    const pages = Array.from({ length: TRIAGE_ITEMS_MAX_PAGES }, (_, p) => ({ data: Array.from({ length: TRIAGE_ITEMS_PAGE_LIMIT }, (_, i) => row(p * TRIAGE_ITEMS_PAGE_LIMIT + i + 1)) }));
    const capped = await listMyTriageItems(client(...pages), OWNER);
    expect(capped.ok && capped.truncated).toBe(true);
  });

  it("orders hard stops first then by id, and never presents failure as all-clear", () => {
    const items = [
      { itemId: id(3), sourceKey: "a", ownerId: OWNER, hardStop: false },
      { itemId: id(2), sourceKey: "a", ownerId: OWNER, hardStop: true },
      { itemId: id(1), sourceKey: "a", ownerId: OWNER, hardStop: false },
    ];
    expect(orderTriageItems(items).map(i => i.itemId)).toEqual([id(2), id(1), id(3)]);
    expect(describeTriageItemsFailure("unavailable")).toMatch(/not evidence that nothing needs attention/);
    expect(describeTriageItemsFailure("unknown")).toMatch(/not evidence that nothing needs attention/);
  });
});
