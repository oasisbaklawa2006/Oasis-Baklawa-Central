import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = join(import.meta.dirname, "../../../..");

const RETIRED_CONFIG_SECTIONS = [
  "[functions.notify-event]",
  "[functions.banyan-central-parser]",
  "[functions.oasis-ai-chat]",
  "[functions.whatsapp-webhook]",
  "[functions.send-whatsapp]",
  "[functions.generate-product-attributes]",
] as const;

describe("Central stale Core-owned edge copies (F-01 / K04)", () => {
  it("omits Core-owned functions from Central supabase/config.toml deploy surface", () => {
    const config = readFileSync(join(REPO_ROOT, "supabase/config.toml"), "utf8");
    for (const section of RETIRED_CONFIG_SECTIONS) {
      expect(config.includes(section), section).toBe(false);
    }
  });

  it("ships CI guardrails that forbid Central edge deploy hooks", () => {
    const pkg = readFileSync(join(REPO_ROOT, "package.json"), "utf8");
    expect(pkg).toContain('"check:no-edge-deploy"');
    expect(readFileSync(join(REPO_ROOT, "scripts/check-no-central-edge-function-deploy.sh"), "utf8")).toContain(
      "supabase functions deploy",
    );
  });
});