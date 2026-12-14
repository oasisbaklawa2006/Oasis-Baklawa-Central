import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("Central authority boundaries", () => {
  it("keeps the Core producer contract visibly unavailable without direct table access", () => {
    const source = read("../fetchOrderDispatchAttentionItems.ts");
    expect(source).toContain("authorized ops_triage_items read contract");
    expect(source).not.toMatch(/\.from\(["']ops_triage_items["']/);
    expect(source).toContain("mapOrderDispatchDisplayItems");
  });

  it("routes alias writes only through the Core governed RPC", () => {
    const drawer = read("../../../components/warroom/AliasDrawer.tsx");
    const productForm = read("../../../pages/admin/AdminProducts.tsx");
    const contract = read("../../core-contracts/productAliasContract.ts");
    expect(drawer).toContain("upsertProductAliasGoverned(defaultCoreRpcClient()");
    expect(contract).toContain('callCoreRpc(client, "upsert_product_alias_governed"');
    expect(drawer).not.toMatch(/from\("products"\)[\s\S]{0,160}update\(\{\s*aliases/);
    expect(drawer).not.toMatch(/from\("product_aliases"\)[\s\S]{0,160}(insert|delete)\(/);
    expect(productForm).not.toMatch(/aliases:\s*typeof formData\.aliases/);
    expect(productForm).toContain("This product form does not write alias fields.");
  });
});
