import { describe, expect, it } from "vitest";
import type { Message } from "../operatorInboxTypes";
import {
  NEW_MESSAGE_LABEL,
  NO_REPLY_LABEL,
  conversationBanner,
  exceptionQueueKeepsPacket,
  latestInboundSnippet,
  orderToolsVisible,
  packetNeedsReview,
  packetPlainStatus,
} from "../operatorInboxTriage";

function msg(id: string, direction: "inbound" | "outbound", at: string, content = id, extra: Partial<Message> = {}): Message {
  return { id, content, message_type: "text", direction, created_at: at, packet_sequence: null, ...extra };
}

const inboundOnly = [msg("a", "inbound", "2026-12-04T10:00:00Z", "Hello,\n  need 75  boxes")];
const answered = [msg("a", "inbound", "2026-12-04T10:00:00Z"), msg("b", "outbound", "2026-12-04T10:05:00Z")];
const followUp = [...answered, msg("c", "inbound", "2026-12-04T10:10:00Z", "Any update?")];

describe("operator inbox triage", () => {
  it("flags a conversation only when no outbound follows the latest inbound", () => {
    expect(packetNeedsReview(inboundOnly)).toBe(true);
    expect(packetNeedsReview(answered)).toBe(false);
    expect(packetNeedsReview(followUp)).toBe(true);
    expect(packetNeedsReview([])).toBe(false);
    expect(packetNeedsReview(null)).toBe(false);
  });

  it("exception queue never hides a customer who is still waiting", () => {
    const base = { exceptionQueueOnly: true, requiresAttention: false };
    expect(exceptionQueueKeepsPacket({ ...base, messages: inboundOnly })).toBe(true);
    expect(exceptionQueueKeepsPacket({ ...base, messages: answered })).toBe(false);
    expect(exceptionQueueKeepsPacket({ ...base, requiresAttention: true, messages: answered })).toBe(true);
    expect(exceptionQueueKeepsPacket({ exceptionQueueOnly: false, requiresAttention: false, messages: answered })).toBe(true);
  });

  it("gives plain-English status and a one-line snippet", () => {
    expect(packetPlainStatus(inboundOnly)).toEqual({ label: NO_REPLY_LABEL, tone: "needs_review" });
    expect(packetPlainStatus(answered).tone).toBe("replied");
    expect(packetPlainStatus([]).tone).toBe("quiet");
    expect(latestInboundSnippet(inboundOnly)).toBe("Hello, need 75 boxes");
    expect(latestInboundSnippet(followUp)).toBe("Any update?");
    expect(latestInboundSnippet([msg("x", "inbound", "2026-12-04T10:00:00Z", "y".repeat(300))], 20)).toHaveLength(20);
    expect(latestInboundSnippet(null)).toBe("");
  });

  it("carries the task and the single next action into the banner", () => {
    expect(conversationBanner(inboundOnly)).toEqual({ title: NEW_MESSAGE_LABEL, nextAction: "Assign or Reply" });
    expect(conversationBanner(answered)).toBeNull();
  });

  it("keeps order tools closed until there are lines or the operator opens them", () => {
    expect(orderToolsVisible(0, false)).toBe(false);
    expect(orderToolsVisible(0, true)).toBe(true);
    expect(orderToolsVisible(3, false)).toBe(true);
  });

  it("does not treat a hard-failed operator reply as a reply", () => {
    const failed = msg("f", "outbound", "2026-12-04T10:05:00Z", "f", { provider: "operator_reply", status: "failed" });
    const sent = msg("s", "outbound", "2026-12-04T10:05:00Z", "s", { provider: "operator_reply", status: "sent" });
    const first = msg("a", "inbound", "2026-12-04T10:00:00Z");
    expect(packetNeedsReview([first, failed])).toBe(true);
    expect(packetPlainStatus([first, failed]).tone).toBe("needs_review");
    expect(packetNeedsReview([first, sent])).toBe(false);
    expect(packetNeedsReview([first, sent, msg("c", "inbound", "2026-12-04T10:10:00Z")])).toBe(true);
  });

  it("keeps a conversation visible when its history did not load", () => {
    const base = { exceptionQueueOnly: true, requiresAttention: false };
    expect(exceptionQueueKeepsPacket({ ...base, messages: [] })).toBe(true);
    expect(exceptionQueueKeepsPacket({ ...base, messages: undefined })).toBe(true);
  });

  it("keeps every conversation visible when a message page failed (partial, oldest-first history)", () => {
    const base = { exceptionQueueOnly: true, requiresAttention: false };
    // History ends on an outbound reply, but a newer inbound may be the page that failed to load.
    expect(exceptionQueueKeepsPacket({ ...base, messages: answered })).toBe(false);
    expect(exceptionQueueKeepsPacket({ ...base, messages: answered, historyComplete: true })).toBe(false);
    expect(exceptionQueueKeepsPacket({ ...base, messages: answered, historyComplete: false })).toBe(true);
  });
});
