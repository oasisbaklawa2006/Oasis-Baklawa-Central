import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildWarRoomClarificationReplyIdempotencyKey } from "@/lib/wa-governance/warRoomClarificationIdempotency";

describe("War Room clarification reply idempotency", () => {
  it("is stable for the same suggestion and message payload", async () => {
    const a = await buildWarRoomClarificationReplyIdempotencyKey("sug-1", "Please confirm quantity");
    const b = await buildWarRoomClarificationReplyIdempotencyKey("sug-1", "Please confirm quantity");
    expect(a).toBe(b);
    expect(a).toMatch(/^central:wa-g16:clarification:[0-9a-f]{64}$/);
  });

  it("changes when the message payload changes", async () => {
    const a = await buildWarRoomClarificationReplyIdempotencyKey("sug-1", "Message A");
    const b = await buildWarRoomClarificationReplyIdempotencyKey("sug-1", "Message B");
    expect(a).not.toBe(b);
  });

  it("SuggestedOrdersTab uses the stable helper instead of crypto.randomUUID for replies", () => {
    const source = readFileSync(
      join(import.meta.dirname, "../../../components/warroom/SuggestedOrdersTab.tsx"),
      "utf8",
    );
    expect(source).toContain("buildWarRoomClarificationReplyIdempotencyKey");
    expect(source).not.toMatch(/idempotency_key:\s*crypto\.randomUUID\(\)/);
  });
});