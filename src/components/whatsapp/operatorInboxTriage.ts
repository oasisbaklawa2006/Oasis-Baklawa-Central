/**
 * Pure triage helpers for the operator inbox list and conversation console.
 * UI defaults only: no data authority, no writes. Core RPCs and RLS remain the enforcement.
 */
import type { Message } from "./operatorInboxTypes";
import { isHardFailedOperatorReply, sortMessagesChronological } from "./operatorInboxUtils";

export const NEW_MESSAGE_LABEL = "New message · Needs review";
export const NO_REPLY_LABEL = "No reply yet";
export const NEW_MESSAGE_NEXT_ACTION = "Assign or Reply";

/**
 * The customer wrote last and no outbound reply exists after their latest inbound message.
 * A hard-failed operator reply never reached the customer, so it does not count as a reply.
 */
export function packetNeedsReview(messages: readonly Message[] | null | undefined): boolean {
  const delivered = sortMessagesChronological([...(messages ?? [])]).filter((m) => !isHardFailedOperatorReply(m));
  return delivered.length > 0 && delivered[delivered.length - 1].direction === "inbound";
}

/**
 * The exception-queue filter hides auto-progressed orders. It must never hide a conversation where the
 * customer is still waiting for a reply, whether the operator turned the filter on or a saved view did.
 */
export function exceptionQueueKeepsPacket(input: {
  exceptionQueueOnly: boolean;
  requiresAttention: boolean;
  messages: readonly Message[] | null | undefined;
  /**
   * False when any message page failed to load. History is read oldest-first, so a partial read can end on an
   * outbound reply while a newer customer message is missing: every reply state is unknown, keep them all.
   */
  historyComplete?: boolean;
}): boolean {
  if (!input.exceptionQueueOnly) return true;
  if (input.historyComplete === false) return true;
  // No loaded history means the reply state is unknown (e.g. a message page failed): keep it visible.
  if (!input.messages || input.messages.length === 0) return true;
  return input.requiresAttention || packetNeedsReview(input.messages);
}

export type PacketPlainStatus = { label: string; tone: "needs_review" | "replied" | "quiet" };

export function packetPlainStatus(messages: readonly Message[] | null | undefined): PacketPlainStatus {
  const list = messages ?? [];
  if (list.length === 0) return { label: "No messages loaded", tone: "quiet" };
  return packetNeedsReview(list)
    ? { label: NO_REPLY_LABEL, tone: "needs_review" }
    : { label: "Replied", tone: "replied" };
}

/** Newest customer message text, flattened to one line for a two-line list snippet. */
export function latestInboundSnippet(messages: readonly Message[] | null | undefined, max = 160): string {
  const inbound = sortMessagesChronological([...(messages ?? [])]).filter((m) => m.direction === "inbound");
  if (inbound.length === 0) return "";
  const flat = (inbound[inbound.length - 1].content ?? "").replace(/\s+/g, " ").trim();
  if (!flat) return "";
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Banner text that carries the task and the single next action into the conversation view. */
export function conversationBanner(messages: readonly Message[] | null | undefined): { title: string; nextAction: string } | null {
  if (!packetNeedsReview(messages)) return null;
  return { title: NEW_MESSAGE_LABEL, nextAction: NEW_MESSAGE_NEXT_ACTION };
}

/** Order tools stay out of the way until there is something to work on, or the operator opens them. */
export function orderToolsVisible(extractedLineCount: number, manuallyOpened: boolean): boolean {
  return extractedLineCount > 0 || manuallyOpened;
}
