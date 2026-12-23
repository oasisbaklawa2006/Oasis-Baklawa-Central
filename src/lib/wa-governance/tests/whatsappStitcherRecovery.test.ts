import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = join(import.meta.dirname, "../../../..");

describe("WhatsApp stitcher recovery (Core-owned edge)", () => {
  it("is not implemented as a Central edge copy", () => {
    expect(existsSync(join(REPO_ROOT, "supabase/functions/whatsapp-message-stitcher/index.ts"))).toBe(false);
    expect(existsSync(join(REPO_ROOT, "supabase/functions/banyan-central-parser/index.ts"))).toBe(false);
  });
});