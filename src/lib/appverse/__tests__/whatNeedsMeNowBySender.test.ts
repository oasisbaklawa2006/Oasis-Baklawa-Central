import { describe, expect, it } from "vitest";
import type { WorkQueueItem } from "@/components/whatsapp/workQueue/workQueueModel";
import { whatsappItemsBySender } from "../whatNeedsMeNow";

const row = (taskId: string, phoneNumber: string | null, lastInboundAt: string) =>
  ({
    taskId,
    packetId: `pkt-${taskId}`,
    phoneNumber,
    lastInboundAt,
    createdAt: lastInboundAt,
    customerLabel: "Customer",
    statusLabel: "New message",
    ownerLabel: "Unassigned",
  }) as WorkQueueItem;

describe("whatsappItemsBySender", () => {
  it("keeps one row per number, on the latest message, and counts the rest", () => {
    const rows = whatsappItemsBySender([
      row("a", "+91 98100 00001", "2026-01-01T00:00:00Z"),
      row("b", "919810000001", "2026-01-03T00:00:00Z"),
      row("c", "919810000002", "2026-01-02T00:00:00Z"),
      row("d", null, "2026-01-02T00:00:00Z"),
      row("e", null, "2026-01-02T00:00:00Z"),
    ]);

    expect(rows.map((item) => item.id)).toEqual(["wa-b", "wa-c", "wa-d", "wa-e"]);
    expect(rows.at(0)).toMatchObject({
      detail: "New message · 2 open",
      openedAt: "2026-01-03T00:00:00Z",
      route: "/admin/operator-inbox?packet=pkt-b",
    });
    expect(rows.at(1)?.detail).toBe("New message");
  });
});
