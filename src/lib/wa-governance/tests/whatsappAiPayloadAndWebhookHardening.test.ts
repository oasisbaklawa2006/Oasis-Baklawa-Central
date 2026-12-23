import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = join(import.meta.dirname, "../../../..");

describe("WhatsApp webhook hardening (Core-owned)", () => {
  it("does not retain a local webhook edge copy in Central", () => {
    expect(existsSync(join(REPO_ROOT, "supabase/functions/whatsapp-webhook/index.ts"))).toBe(false);
  });
});