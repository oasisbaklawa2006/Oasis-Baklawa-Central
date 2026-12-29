import { supabase } from "@/integrations/supabase/client";
import type { Message, OperatorInboxPacket, OutboundReplyMeta, OutboundReplyState } from "./operatorInboxTypes";
import { sortMessagesChronological } from "./operatorInboxUtils";

/**
 * Outbound half of the conversation. Core keeps staff and automatic replies in the governed reply
 * outbox, not in `whatsapp_messages`, so the thread has to read both. Read-only, through RLS.
 */

const PACKET_ID_CHUNK = 55;
const REPLIES_PAGE_SIZE = 900;

const REPLY_COLUMNS =
  "id,packet_id,message_body,message_type,template_name,status,message_origin,created_at,accepted_at,delivered_at,read_at,last_error_code,quarantine_reason";

export type ReplyOutboxRow = {
  id: string;
  packet_id: string;
  message_body: string;
  message_type: string;
  template_name: string | null;
  status: string;
  message_origin: string;
  created_at: string;
  accepted_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  last_error_code: string | null;
  quarantine_reason: string | null;
};

const STATE_BY_STATUS = new Map<string, OutboundReplyState>([
  ["QUEUED", "queued"],
  ["SENDING", "queued"],
  ["FAILED_RETRYABLE", "queued"],
  ["ACCEPTANCE_UNKNOWN", "unconfirmed"],
  ["ACCEPTED", "sent"],
  ["DELIVERED", "delivered"],
  ["READ", "read"],
  ["FAILED_FINAL", "failed"],
  ["CANCELLED", "not_sent"],
  ["QUARANTINED", "not_sent"],
]);

const REASONS = new Map<string, string>([
  ["WA_CONTACT_OPTED_OUT", "The customer asked us to stop messaging."],
  ["WA_SERVICE_WINDOW_CLOSED", "More than 24 hours since the customer's last message."],
  ["131047", "More than 24 hours since the customer's last message."],
  ["HTTP_401", "The WhatsApp provider rejected our sign-in."],
  ["PROVIDER_NOT_CONFIGURED", "The WhatsApp provider is not set up."],
  ["NETWORK_TIMEOUT", "The WhatsApp provider did not answer in time."],
]);

export function replyReasonText(code: string | null | undefined): string | null {
  const key = code?.trim();
  if (!key) return null;
  return REASONS.get(key) ?? `Reason code: ${key}`;
}

export function replyRowToMessage(row: ReplyOutboxRow): Message {
  // An unknown status must never look like a successful send.
  const state = STATE_BY_STATUS.get(row.status) ?? "unconfirmed";
  const reply: OutboundReplyMeta = {
    state,
    automatic: row.message_origin === "AUTONOMOUS",
    stateAt: row.read_at ?? row.delivered_at ?? row.accepted_at,
    reason: state === "sent" || state === "delivered" || state === "read"
      ? null
      : replyReasonText(row.quarantine_reason ?? row.last_error_code),
  };
  return {
    id: row.id,
    content: row.message_body,
    message_type: row.message_type.toLowerCase(),
    direction: "outbound",
    created_at: row.created_at,
    packet_sequence: null,
    status: state,
    provider: "operator_reply",
    provider_message_id: null,
    packet_id: row.packet_id,
    reply,
  };
}

const STATE_LABELS = new Map<OutboundReplyState, string>([
  ["queued", "Waiting to send"],
  ["unconfirmed", "Not confirmed. Do not resend."],
  ["sent", "✓ Sent"],
  ["delivered", "✓✓ Delivered"],
  ["read", "✓✓ Read"],
  ["failed", "Failed"],
  ["not_sent", "Not sent"],
]);

export function replyStateLabel(state: OutboundReplyState): string {
  return STATE_LABELS.get(state) ?? "Not confirmed. Do not resend.";
}

/** Whole conversation: customer messages plus every reply, oldest first. */
export function packetThread(packet: Pick<OperatorInboxPacket, "messages" | "replies"> | null | undefined): Message[] {
  return sortMessagesChronological([...(packet?.messages ?? []), ...(packet?.replies ?? [])]);
}

/** The open entry's thread plus the customer's other messages, each once. */
export function withCustomerHistory(thread: Message[], history: Message[]): Message[] {
  if (history.length === 0) return thread;
  const seen = new Set(thread.map((message) => message.id));
  return sortMessagesChronological([...thread, ...history.filter((message) => !seen.has(message.id))]);
}

export type BatchRepliesResult = { byPacket: Map<string, Message[]>; errors: string[] };

export async function fetchRepliesForPacketIdsBatch(
  packetIds: string[],
  signal?: AbortSignal,
): Promise<BatchRepliesResult> {
  const byPacket = new Map<string, Message[]>();
  const errors: string[] = [];
  for (let i = 0; i < packetIds.length; i += PACKET_ID_CHUNK) {
    const chunk = packetIds.slice(i, i + PACKET_ID_CHUNK);
    for (let from = 0; ; from += REPLIES_PAGE_SIZE) {
      if (signal?.aborted) throw new Error("Inbox reply read cancelled");
      const query = supabase
        .from("whatsapp_operator_reply_outbox")
        .select(REPLY_COLUMNS)
        .in("packet_id", chunk)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + REPLIES_PAGE_SIZE - 1);
      const { data, error } = await (signal ? query.abortSignal(signal) : query);
      if (signal?.aborted) throw new Error("Inbox reply read cancelled");
      if (error) {
        console.warn("[OperatorInbox] replies:", error.message);
        errors.push(`Sent replies could not be loaded, so some conversations may look unanswered: ${error.message}`);
        break;
      }
      const rows = (data ?? []) as unknown as ReplyOutboxRow[];
      for (const row of rows) {
        const list = byPacket.get(row.packet_id);
        if (list) list.push(replyRowToMessage(row));
        else byPacket.set(row.packet_id, [replyRowToMessage(row)]);
      }
      if (rows.length < REPLIES_PAGE_SIZE) break;
    }
  }
  return { byPacket, errors };
}
