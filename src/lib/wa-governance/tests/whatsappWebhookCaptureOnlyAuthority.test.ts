import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = join(import.meta.dirname, "../../../..");

describe("WhatsApp webhook ingress (Core-owned)", () => {
  it("is not mirrored as a deployable edge function in Central", () => {
    expect(existsSync(join(REPO_ROOT, "supabase/functions/whatsapp-webhook/index.ts"))).toBe(false);
    expect(existsSync(join(REPO_ROOT, "supabase/functions/whatsapp-message-stitcher/index.ts"))).toBe(false);
  });
});