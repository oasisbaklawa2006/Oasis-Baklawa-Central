/** Shared shapes for operator inbox presentational pieces. */

export type OutboundReplyState = "queued" | "unconfirmed" | "sent" | "delivered" | "read" | "failed" | "not_sent";

/** Delivery facts for a reply read from the governed reply outbox. */
export interface OutboundReplyMeta {
  state: OutboundReplyState;
  /** Sent by the automatic receipt flow rather than a person. */
  automatic: boolean;
  /** When the current state was reached, if the provider told us. */
  stateAt: string | null;
  /** Plain-language reason when the reply did not go out. */
  reason: string | null;
}

export interface Message {
  id: string;
  content: string | null;
  message_type: string;
  direction: "inbound" | "outbound";
  created_at: string | null;
  packet_sequence: number | null;
  /** Present when selected in PostgREST (optional for backward compat). */
  status?: string | null;
  provider?: string | null;
  provider_message_id?: string | null;
  /** Provider/storage media reference; interpretation remains server-side. */
  media_url?: string | null;
  /** Present when loading messages via batched `.in('packet_id', …)` selects. */
  packet_id?: string | null;
  /** Present only on replies read from the reply outbox. */
  reply?: OutboundReplyMeta;
}

/** Packet row shape for the operator inbox; mutations use governed Edge/Core contracts only. */
export interface OperatorInboxPacket {
  id: string;
  contact_id: string;
  fragment_count: number;
  status: string;
  first_message_at: string;
  last_message_at: string;
  stitched_content: unknown;
  messages?: Message[];
  /** Outbound replies, kept apart so order extraction and matching only ever see `messages`. */
  replies?: Message[];
  customer_name?: string;
  phone_number?: string;
  wa_contact_id?: string | null;
  whatsapp_contacts?: {
    phone_number: string | null;
    customer_name: string | null;
    wa_contact_id?: string | null;
  } | null;
}
