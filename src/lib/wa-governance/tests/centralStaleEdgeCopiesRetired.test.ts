import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = join(import.meta.dirname, "../../../..");

const RETIRED_CORE_EDGE_PATHS = [
  "supabase/functions/banyan-central-parser",
  "supabase/functions/oasis-ai-chat",
  "supabase/functions/generate-product-attributes",
  "supabase/functions/notify-event",
  "supabase/functions/whatsapp-webhook",
  "supabase/functions/whatsapp-message-stitcher",
  "supabase/functions/whatsapp-operator-reply",
  "supabase/functions/whatsapp-identify-sender",
  "supabase/functions/whatsapp-classify-intent",
  "supabase/functions/whatsapp-route-packet",
  "supabase/functions/whatsapp-otp",
  "supabase/functions/send-whatsapp",
  "supabase/functions/send-whatsapp-automation",
  "supabase/functions/_shared/whatsappBufferReconciler.ts",
  "supabase/functions/_shared/click2apiWebhookAuth.ts",
  "supabase/functions/_shared/wa-governance",
] as const;

describe("Central stale Core-owned edge copies (F-01 / K04)", () => {
  it("does not retain deployable copies under supabase/functions", () => {
    for (const relative of RETIRED_CORE_EDGE_PATHS) {
      expect(existsSync(join(REPO_ROOT, relative)), relative).toBe(false);
    }
  });
});