import { describe, expect, it } from "vitest";
import { conversationBanner } from "./operatorInboxTriage";
import { readRepoSource } from "@/lib/wa-governance/stage1PostgrestWriteScan";
import { WHATSAPP_INBOX_INVOKE_SCAN_FILE } from "@/lib/wa-governance/stage1InvokeScan";
import { join } from "node:path";

const inbox = readRepoSource(join(import.meta.dirname, "../../.."), WHATSAPP_INBOX_INVOKE_SCAN_FILE);

describe("single conversation view keeps the thread readable", () => {
  it("leaves the inbox-wide strips out when one conversation is open", () => {
    expect(inbox).toContain("showObservabilityStrip && !openedFromQueue");
    expect(inbox).toContain('(openedFromQueue || (isNarrow && selectedPacket)) && "hidden"');
  });

  it("does not show a dead reply box while the 24-hour window is closed", () => {
    expect(inbox).toContain('replyBlock === "WA_SERVICE_WINDOW_CLOSED" && !governedContextError && "hidden"');
  });

  it("has no banner for an empty conversation", () => {
    expect(conversationBanner([])).toBeNull();
  });
});
