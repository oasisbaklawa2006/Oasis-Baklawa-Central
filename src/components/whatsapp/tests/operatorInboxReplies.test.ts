import { beforeEach, describe, expect, it, vi } from "vitest";

const range = vi.fn();
const from = vi.fn((_table: string) => {
  const query = {
    select: () => query,
    in: () => query,
    order: () => query,
    range,
  };
  return query;
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => from(table) } }));

import type { Message, OutboundReplyState } from "../operatorInboxTypes";
import {
  fetchRepliesForPacketIdsBatch,
  packetThread,
  replyRowToMessage,
  replyStateLabel,
  type ReplyOutboxRow,
} from "../operatorInboxReplies";
import { packetNeedsReview } from "../operatorInboxTriage";
import { inferPacketHealth, latestUnansweredInbound, selectFailedMessagesForReadOnlyPanel } from "../operatorInboxUtils";

const row = (over: Partial<ReplyOutboxRow> = {}): ReplyOutboxRow => ({
  id: "r1",
  packet_id: "p1",
  message_body: "On its way",
  message_type: "TEXT",
  template_name: null,
  status: "ACCEPTED",
  message_origin: "STAFF",
  created_at: "2026-12-04T10:05:00+00:00",
  accepted_at: "2026-12-04T10:05:02+00:00",
  delivered_at: null,
  read_at: null,
  last_error_code: null,
  quarantine_reason: null,
  ...over,
});
const inbound = (id: string, at: string): Message => ({
  id,
  content: "Any update?",
  message_type: "text",
  direction: "inbound",
  created_at: at,
  packet_sequence: 1,
});
const first = inbound("a", "2026-12-04T10:00:00Z");
const needsReview = (over: Partial<ReplyOutboxRow>) => packetNeedsReview([first, replyRowToMessage(row(over))]);

beforeEach(() => {
  from.mockClear();
  range.mockReset();
});

describe("replies from the outbox", () => {
  it.each([
    ["queued", "Waiting to send"],
    ["unconfirmed", "Not confirmed. Do not resend."],
    ["sent", "✓ Sent"],
    ["delivered", "✓✓ Delivered"],
    ["read", "✓✓ Read"],
    ["failed", "Failed"],
    ["not_sent", "Not sent"],
  ] as const)("labels %s as %s", (state, label) => {
    expect(replyStateLabel(state)).toBe(label);
  });

  it("treats unexpected runtime states as unconfirmed", () => {
    expect(replyStateLabel("__proto__" as OutboundReplyState)).toBe("Not confirmed. Do not resend.");
    expect(replyStateLabel("constructor" as OutboundReplyState)).toBe("Not confirmed. Do not resend.");
  });

  it.each([
    ["QUEUED", "queued"],
    ["ACCEPTANCE_UNKNOWN", "unconfirmed"],
    ["ACCEPTED", "sent"],
    ["DELIVERED", "delivered"],
    ["READ", "read"],
    ["FAILED_FINAL", "failed"],
    ["QUARANTINED", "not_sent"],
    ["CANCELLED", "not_sent"],
    ["SOMETHING_NEW", "unconfirmed"],
  ])("shows %s as %s", (status, state) => {
    expect(replyRowToMessage(row({ status })).reply?.state).toBe(state);
  });

  it("explains a failure in plain words and never on a reply that went out", () => {
    expect(replyRowToMessage(row({ status: "FAILED_FINAL", last_error_code: "131047" })).reply?.reason).toMatch(/24 hours/);
    expect(replyRowToMessage(row({ status: "FAILED_FINAL", last_error_code: "X9" })).reply?.reason).toBe("Reason code: X9");
    expect(replyRowToMessage(row({ status: "READ", last_error_code: "HTTP_401" })).reply?.reason).toBeNull();
  });

  it("puts replies in time order with customer messages and leaves the messages list alone", () => {
    const packet = { messages: [first, inbound("b", "2026-12-04T10:10:00Z")], replies: [replyRowToMessage(row())] };
    expect(packetThread(packet).map((m) => m.id)).toEqual(["a", "r1", "b"]);
    expect(packet.messages).toHaveLength(2);
  });

  it("only a person's reply that went out or is on its way answers the customer", () => {
    expect(needsReview({})).toBe(false);
    expect(needsReview({ status: "QUEUED" })).toBe(false);
    expect(needsReview({ message_origin: "AUTONOMOUS" })).toBe(true);
    expect(needsReview({ status: "FAILED_FINAL" })).toBe(true);
    expect(needsReview({ status: "CANCELLED" })).toBe(true);
  });

  it("points at the customer's message, not at an automatic receipt after it", () => {
    expect(latestUnansweredInbound([first, replyRowToMessage(row({ message_origin: "AUTONOMOUS" }))])?.id).toBe("a");
  });

  it("raises a send failure only for staff replies, until a later one goes out", () => {
    const failed = replyRowToMessage(row({ status: "FAILED_FINAL" }));
    const retried = replyRowToMessage(row({ id: "r2", created_at: "2026-12-04T10:08:00+00:00" }));
    const receipt = replyRowToMessage(row({ status: "FAILED_FINAL", message_origin: "AUTONOMOUS" }));
    const at = "2026-12-04T10:00:00Z";
    expect(inferPacketHealth(at, [first, failed])).toBe("operator_issue");
    expect(inferPacketHealth(at, [first, failed, retried])).toBe("healthy");
    expect(inferPacketHealth(at, [first, receipt])).not.toBe("operator_issue");
    expect(selectFailedMessagesForReadOnlyPanel([receipt, failed])).toEqual([failed]);
  });

  it("reads the outbox and reports a failed read instead of hiding it", async () => {
    range.mockResolvedValueOnce({ data: [row(), row({ id: "r2" })], error: null });
    const ok = await fetchRepliesForPacketIdsBatch(["p1"]);
    expect(from).toHaveBeenCalledWith("whatsapp_operator_reply_outbox");
    expect(ok.byPacket.get("p1")).toHaveLength(2);
    expect(ok.errors).toEqual([]);

    range.mockResolvedValueOnce({ data: null, error: { message: "denied" } });
    const failed = await fetchRepliesForPacketIdsBatch(["p1"]);
    expect(failed.errors[0]).toMatch(/Sent replies could not be loaded/);
  });
});
