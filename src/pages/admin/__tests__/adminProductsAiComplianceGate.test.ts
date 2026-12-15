import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Point 27, Finding 3: AI-generated allergen/ingredient/HSN/GST data from
// handleAiFullGenerate() must not silently become saved product truth - the
// operator must explicitly review it before handleSaveProduct() can persist.
// This regression guard is source-based (not component-rendered) because this
// file has no React Testing Library harness; it protects the specific
// invariant regardless of internal implementation shuffling.
describe("AdminProducts AI compliance review gate", () => {
  const source = readFileSync(join(__dirname, "../AdminProducts.tsx"), "utf8");

  it("keeps the retired generator from creating AI compliance data", () => {
    expect(source).not.toContain("generate-product-attributes");
    expect(source).not.toMatch(/setAiComplianceUnreviewed\(true\)/);
  });

  it("blocks handleSaveProduct while AI compliance data is unreviewed", () => {
    const saveFnStart = source.indexOf("const handleSaveProduct = async () => {");
    expect(saveFnStart).toBeGreaterThan(-1);
    const nextTwoHundred = source.slice(saveFnStart, saveFnStart + 400);
    expect(nextTwoHundred).toMatch(/if\s*\(aiComplianceUnreviewed\)/);
  });

  it("provides an explicit reviewer acknowledgement control, not just a silent auto-clear", () => {
    expect(source).toContain("Mark as reviewed");
  });
});

// Point 22 / Point 27: product image uploads route through governed document-storage.
describe("AdminProducts image upload validation", () => {
  const source = readFileSync(join(__dirname, "../AdminProducts.tsx"), "utf8");

  it("routes image uploads through governed document-storage instead of direct storage calls", () => {
    const uploadFnStart = source.indexOf("const handleImageUpload = async");
    expect(uploadFnStart).toBeGreaterThan(-1);
    const governedUploadIndex = source.indexOf("executeGovernedUpload", uploadFnStart);
    expect(governedUploadIndex).toBeGreaterThan(-1);
    expect(source.indexOf("supabase.storage", uploadFnStart)).toBe(-1);
  });

  it("binds product image uploads to the editing product when available", () => {
    expect(source).toContain('documentClass: "product_image"');
    expect(source).toContain("productId: editingProduct?.id");
  });
});

// The retired attribute endpoint must never be invoked.
describe("AdminProducts AI attribute generator retirement", () => {
  const source = readFileSync(join(__dirname, "../AdminProducts.tsx"), "utf8");

  it("keeps the manual-entry explanation and removes the retired function call", () => {
    expect(source).toContain("AI attribute generation is unavailable");
    expect(source).not.toContain("generate-product-attributes");
  });

  it("keeps the retired generator control visibly disabled", () => {
    expect(source).toMatch(/disabled=\{aiAttributeGenerationRetired \|\|/);
    expect(source).toContain('data-testid="ai-attributes-unavailable"');
  });
});
