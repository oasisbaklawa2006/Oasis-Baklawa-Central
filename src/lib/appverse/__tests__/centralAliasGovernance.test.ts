import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fetchOrderDispatchAttentionItems } from "../fetchOrderDispatchAttentionItems";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("Central authority boundaries", () => {
  it("keeps triage visibly unavailable until an authorized producer read exists", async () => {
    await expect(fetchOrderDispatchAttentionItems()).resolves.toEqual({
      items: [],
      error: expect.stringContaining("authorized ops_triage_items read contract"),
    });
  });

  it("routes alias writes only through the Core governed RPC", () => {
    const drawer = read("../../../components/warroom/AliasDrawer.tsx");
    const productForm = read("../../../pages/admin/AdminProducts.tsx");
    expect(drawer).toContain('rpc("upsert_product_alias_governed"');
    expect(drawer).not.toMatch(/from\("products"\)[\s\S]{0,160}update\(\{\s*aliases/);
    expect(drawer).not.toMatch(/from\("product_aliases"\)[\s\S]{0,160}(insert|delete)\(/);
    expect(productForm).not.toMatch(/aliases:\s*typeof formData\.aliases/);
    expect(productForm).toContain("This product form does not write alias fields.");
  });
});
