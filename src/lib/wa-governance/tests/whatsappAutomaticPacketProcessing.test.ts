import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = join(import.meta.dirname, "../../../..");

describe("WhatsApp automatic packet processing (Core-owned edge)", () => {
  it("is not mirrored under supabase/functions in Central", () => {
    expect(existsSync(join(REPO_ROOT, "supabase/functions/whatsapp-message-stitcher/index.ts"))).toBe(false);
  });
});