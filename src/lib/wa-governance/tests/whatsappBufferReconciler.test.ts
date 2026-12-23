import { describe, expect, it } from "vitest";
import {
  BUFFER_IDLE_SECONDS,
  earliestCreatedAtBySender,
  latestCreatedAtBySender,
  normalizeSenderPhoneLast10,
  pickIdleSenders,
  to91FromSenderLast10,
} from "@/lib/wa-governance/edge-pure/whatsappBufferReconcilerPure";

describe("whatsappBufferReconciler", () => {
  it("normalizes sender phones for governed contact lookup", () => {
    expect(normalizeSenderPhoneLast10("919891162212")).toBe("9891162212");
    expect(to91FromSenderLast10("9891162212")).toBe("919891162212");
    expect(BUFFER_IDLE_SECONDS).toBe(60);
  });

  it("only considers senders idle after the debounce window", () => {
    const rows = [
      { id: "a", sender_phone: "9891162212", created_at: "2026-09-13T10:00:00.000Z", bundle_status: "pending" },
      { id: "b", sender_phone: "9123456789", created_at: "2026-09-13T11:00:00.000Z", bundle_status: "pending" },
    ];
    const senderLatest = latestCreatedAtBySender(rows);
    const eligible = pickIdleSenders(senderLatest, "2026-09-13T10:01:00.000Z");
    expect(eligible).toEqual(["9891162212"]);
  });

  it("compares timestamptz values by epoch rather than lexical formatting", () => {
    const rows = [
      {
        id: "recent-offset",
        sender_phone: "9891162212",
        created_at: "2026-09-13T10:00:00.500123+00:00",
        bundle_status: "pending",
      },
      {
        id: "older-z",
        sender_phone: "9891162212",
        created_at: "2026-09-13T09:59:59.900Z",
        bundle_status: "pending",
      },
    ];

    const senderLatest = latestCreatedAtBySender(rows);
    expect(senderLatest.get("9891162212")).toBe("2026-09-13T10:00:00.500123+00:00");
    expect(pickIdleSenders(senderLatest, "2026-09-13T10:00:00.500Z")).toEqual([]);
  });

  it("tracks the earliest pending row so historical packets cannot authorize a newer flush", () => {
    const rows = [
      { id: "new-1", sender_phone: "9891162212", created_at: "2026-09-13T12:00:00.000Z", bundle_status: "pending" },
      { id: "new-2", sender_phone: "9891162212", created_at: "2026-09-13T12:00:10.000Z", bundle_status: "pending" },
    ];

    expect(earliestCreatedAtBySender(rows).get("9891162212")).toBe("2026-09-13T12:00:00.000Z");
  });

  it("no longer mirrors the reconciler edge implementation in Central (Core-owned)", async () => {
    const { existsSync } = await import("node:fs");
    const { join } = await import("node:path");
    expect(
      existsSync(join(import.meta.dirname, "../../../../supabase/functions/_shared/whatsappBufferReconciler.ts")),
    ).toBe(false);
  });
});
