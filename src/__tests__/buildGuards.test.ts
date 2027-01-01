import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assertPreviewUsesTestDatabase } from "@/lib/buildGuards";

// Audit G4-01 and G4-04.
describe("build guards", () => {
  const live = "https://tcxvcatsqqertcnycuop.supabase.co";

  it("stops a preview build that points at the live database", () => {
    expect(() => assertPreviewUsesTestDatabase({ VERCEL_ENV: "preview", VITE_SUPABASE_URL: live })).toThrow(/preview/i);
  });

  it("lets production, test previews and CI builds through", () => {
    expect(() => assertPreviewUsesTestDatabase({ VERCEL_ENV: "production", VITE_SUPABASE_URL: live })).not.toThrow();
    expect(() => assertPreviewUsesTestDatabase({ VERCEL_ENV: "preview", VITE_SUPABASE_URL: "https://abc.supabase.co" })).not.toThrow();
    expect(() => assertPreviewUsesTestDatabase({ VITE_SUPABASE_URL: live })).not.toThrow();
  });

  it.each(["index.html", "src/pages/admin/AdminSettings.tsx"])("%s carries no live database address", (path) => {
    expect(readFileSync(path, "utf8")).not.toMatch(/tcxvcatsqqertcnycuop/);
  });
});
