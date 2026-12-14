import { describe, expect, it, vi } from "vitest";
import type { CoreRpcClient } from "../coreRpc";
import { describeAliasFailure, normalizeAliasKey, upsertProductAliasGoverned } from "../productAliasContract";

const PRODUCT = "11111111-1111-4111-8111-111111111111";
const row = { id: "22222222-2222-4222-8222-222222222222", alias_text: "Pista Roll", canonical_name: "Pistachio Roll", product_id: PRODUCT };

function client(result: { data?: unknown; error?: { code?: string; message?: string } | null }): CoreRpcClient & { rpc: ReturnType<typeof vi.fn> } {
  return { rpc: vi.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null }) } as never;
}

describe("upsertProductAliasGoverned (Core #679)", () => {
  it("calls the governed RPC with the exact parameter names and a whitespace-normalised alias", async () => {
    const c = client({ data: row });
    const result = await upsertProductAliasGoverned(c, PRODUCT, "  Pista   Roll ");
    expect(c.rpc).toHaveBeenCalledWith("upsert_product_alias_governed", { p_product_id: PRODUCT, p_alias: "Pista Roll" });
    expect(result).toEqual({ ok: true, row: { id: row.id, aliasText: "Pista Roll", canonicalName: "Pistachio Roll", productId: PRODUCT } });
  });

  it("maps a role denial (ALIAS_WRITE_FORBIDDEN / 42501) to forbidden", async () => {
    const r = await upsertProductAliasGoverned(client({ error: { code: "42501", message: "ALIAS_WRITE_FORBIDDEN" } }), PRODUCT, "x");
    expect(r).toEqual({ ok: false, failure: "forbidden" });
    expect(describeAliasFailure("forbidden", "x")).toMatch(/Admin or Super Admin/);
  });

  it("maps case/whitespace-normalised collisions (PRODUCT_ALIAS_COLLISION / 23505) to collision", async () => {
    const r = await upsertProductAliasGoverned(client({ error: { code: "23505", message: "PRODUCT_ALIAS_COLLISION" } }), PRODUCT, "PISTA  roll");
    expect(r).toEqual({ ok: false, failure: "collision" });
    expect(describeAliasFailure("collision", "PISTA roll")).toMatch(/already used by another product/);
  });

  it("maps invalid, not-found and auth failures", async () => {
    expect(await upsertProductAliasGoverned(client({ error: { code: "22023", message: "INVALID_PRODUCT_ALIAS" } }), PRODUCT, "x")).toEqual({ ok: false, failure: "invalid" });
    expect(await upsertProductAliasGoverned(client({ error: { code: "P0002", message: "PRODUCT_NOT_FOUND" } }), PRODUCT, "x")).toEqual({ ok: false, failure: "not_found" });
    expect(await upsertProductAliasGoverned(client({ error: { code: "28000", message: "AUTH_REQUIRED" } }), PRODUCT, "x")).toEqual({ ok: false, failure: "auth" });
  });

  it("fails closed as unavailable when the function is not deployed, and never claims a write", async () => {
    const r = await upsertProductAliasGoverned(client({ error: { code: "PGRST202", message: "Could not find the function public.upsert_product_alias_governed" } }), PRODUCT, "x");
    expect(r).toEqual({ ok: false, failure: "unavailable" });
    expect(describeAliasFailure("unavailable", "x")).toMatch(/Nothing was saved/);
  });

  it("treats a success with no row as unknown, not as a saved alias", async () => {
    expect(await upsertProductAliasGoverned(client({ data: null }), PRODUCT, "x")).toEqual({ ok: false, failure: "unknown" });
  });

  it("rejects bad input before any network call", async () => {
    const c = client({ data: row });
    expect(await upsertProductAliasGoverned(c, "not-a-uuid", "x")).toEqual({ ok: false, failure: "invalid" });
    expect(await upsertProductAliasGoverned(c, PRODUCT, "   ")).toEqual({ ok: false, failure: "invalid" });
    expect(await upsertProductAliasGoverned(c, PRODUCT, "a".repeat(161))).toEqual({ ok: false, failure: "invalid" });
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("turns a thrown transport failure into a failure result", async () => {
    const c = { rpc: vi.fn().mockRejectedValue(new Error("network")) } as unknown as CoreRpcClient;
    expect((await upsertProductAliasGoverned(c, PRODUCT, "x")).ok).toBe(false);
  });

  it("normalises keys like Core (collapse whitespace, trim, lowercase)", () => {
    expect(normalizeAliasKey("  PISTA \t Roll ")).toBe("pista roll");
  });
});
