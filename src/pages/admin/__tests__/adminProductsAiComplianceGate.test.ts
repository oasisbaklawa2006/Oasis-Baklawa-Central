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

  it("sets an unreviewed flag when AI compliance data is generated", () => {
    expect(source).toMatch(/setAiComplianceUnreviewed\(true\)/);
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

// R2 / AdminProducts:510 — the generate-product-attributes Edge Function is retired
// (HTTP 410). The generator button must stay disabled with a visible explanation.
describe("AdminProducts AI attribute generator retirement", () => {
  const source = readFileSync(join(__dirname, "../AdminProducts.tsx"), "utf8");

  it("declares the generator retired and short-circuits the handler before any invoke", () => {
    expect(source).toMatch(/const aiAttributeGenerationRetired = true;/);
    const handlerStart = source.indexOf("const handleAiFullGenerate = async () => {");
    const invokeAt = source.indexOf('supabase.functions.invoke("generate-product-attributes"', handlerStart);
    const guardAt = source.indexOf("if (aiAttributeGenerationRetired)", handlerStart);
    expect(guardAt).toBeGreaterThan(handlerStart);
    expect(guardAt).toBeLessThan(invokeAt);
  });

  it("disables the button and renders an explanatory message", () => {
    expect(source).toMatch(/disabled=\{aiAttributeGenerationRetired \|\|/);
    expect(source).toContain('data-testid="ai-attributes-unavailable"');
  });

  it("does not re-point the generator to catalogue-ai-copy", () => {
    expect(source).not.toContain("catalogue-ai-copy");
  });
});
