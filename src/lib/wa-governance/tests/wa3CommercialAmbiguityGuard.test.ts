import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = join(import.meta.dirname, "../../../..");

describe("WA-3 commercial ambiguity guard (Core webhook)", () => {
  it("relies on Core-deployed whatsapp-webhook, not a Central copy", () => {
    expect(existsSync(join(REPO_ROOT, "supabase/functions/whatsapp-webhook/index.ts"))).toBe(false);
  });
});