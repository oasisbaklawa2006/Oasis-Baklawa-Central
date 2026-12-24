import { callCoreRpc, errorHas, isRpcUnavailable, isUuid, type CoreRpcClient, type CoreRpcError } from "./coreRpc";

/** Core migration 20261224100000: the staff side of the buyer's support conversation. Core decides who may use it. */
export const SUPPORT_REPLY_MAX = 4000;

export interface SupportMessage {
  id: string;
  fromCustomer: boolean;
  authorName: string | null;
  body: string;
  createdAt: string;
}

export type SupportConversationFailure = "unavailable" | "forbidden" | "missing" | "closed" | "invalid" | "unknown";
export type SupportConversationResult<T> = { ok: true; value: T } | { ok: false; failure: SupportConversationFailure };

function classify(error: CoreRpcError): SupportConversationFailure {
  if (isRpcUnavailable(error)) return "unavailable";
  if (errorHas(error, "SUPPORT_TICKET_CLOSED")) return "closed";
  if (errorHas(error, "SUPPORT_TICKET_NOT_FOUND")) return "missing";
  if (errorHas(error, "SUPPORT_MESSAGE_INVALID")) return "invalid";
  if (errorHas(error, "SUPPORT_STAFF_REQUIRED", "42501")) return "forbidden";
  return "unknown";
}

function parseMessage(raw: unknown): SupportMessage | null {
  const row = (raw ?? {}) as Record<string, unknown>;
  if (!isUuid(row.message_id) || typeof row.body !== "string" || typeof row.author_kind !== "string") return null;
  if (typeof row.created_at !== "string" || Number.isNaN(Date.parse(row.created_at))) return null;
  return {
    id: row.message_id,
    fromCustomer: row.author_kind === "buyer",
    authorName: typeof row.author_name === "string" ? row.author_name : null,
    body: row.body,
    createdAt: row.created_at,
  };
}

export async function listSupportMessages(client: CoreRpcClient, ticketId: string): Promise<SupportConversationResult<SupportMessage[]>> {
  const { data, error } = await callCoreRpc(client, "staff_support_messages_v1", { p_ticket_id: ticketId });
  if (error) return { ok: false, failure: classify(error) };
  const messages = Array.isArray(data) ? data.map(parseMessage).filter((row) => row !== null) : [];
  // A dropped row could be the customer's latest question, so a partial conversation is never shown.
  if (!Array.isArray(data) || messages.length !== data.length) return { ok: false, failure: "unknown" };
  return { ok: true, value: messages };
}

/** Tickets whose latest message is the customer's. */
export async function listTicketsAwaitingReply(client: CoreRpcClient): Promise<SupportConversationResult<Set<string>>> {
  const { data, error } = await callCoreRpc(client, "staff_support_waiting_v1");
  if (error) return { ok: false, failure: classify(error) };
  if (!Array.isArray(data)) return { ok: false, failure: "unknown" };
  const rows = data as { ticket_id?: unknown; last_author_kind?: unknown }[];
  return { ok: true, value: new Set(rows.filter((row) => row.last_author_kind === "buyer").map((row) => String(row.ticket_id))) };
}

export async function postSupportReply(client: CoreRpcClient, ticketId: string, body: string, idempotencyKey: string): Promise<SupportConversationResult<null>> {
  const { data, error } = await callCoreRpc(client, "staff_support_post_message_v1", {
    p_ticket_id: ticketId,
    p_body: body.trim(),
    p_idempotency_key: idempotencyKey,
  });
  if (error) return { ok: false, failure: classify(error) };
  const row = (Array.isArray(data) ? data[0] : data) as { message_id?: unknown } | null | undefined;
  return isUuid(row?.message_id) ? { ok: true, value: null } : { ok: false, failure: "unknown" };
}
