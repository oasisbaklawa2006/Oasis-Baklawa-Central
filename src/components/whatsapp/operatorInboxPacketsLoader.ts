// src/components/whatsapp/operatorInboxPacketsLoader.ts
// Bounded, recent-first packet loading for the operator inbox initial load.
//
// Root cause of the ~71s skeleton: the inbox used to fetch up to 1000 open
// packets, then hydrate message history in sequential 55-packet chunks
// before flipping `loading` to false. This module bounds the initial and
// paginated fetches to a small window so the first paint is fast, while
// keeping newest-first ordering, RLS, and governed context untouched.

import { utcIso } from "@/lib/wa-governance/utcTimestamp";
import { supabase } from "@/integrations/supabase/client";
import type { OperatorInboxPacket } from "./operatorInboxTypes";

/** Conservative initial window so the operator UI becomes usable promptly. */
export const OPERATOR_INBOX_INITIAL_PACKET_LIMIT = 150;
/** Page size for explicit "load more" pagination beyond the initial window. */
export const OPERATOR_INBOX_PACKET_PAGE_SIZE = 150;
/** A stalled dependency (network hang) must not leave the skeleton up forever. */
export const OPERATOR_INBOX_LOAD_TIMEOUT_MS = 20000;

export interface GovernedPotentialOrder {
  id: string;
  provider_message_id: string;
  state: string;
  queue: string;
  next_action: string;
  next_action_due_at: string;
  owner_id: string | null;
}

/** Canonical WA-4 commercial-evidence media processing states (whatsapp_commercial_evidence.processing_state). */
export type GovernedEvidenceProcessingState =
  | "PENDING"
  | "PROCESSING"
  | "SUCCEEDED"
  | "UNSUPPORTED"
  | "CORRUPT"
  | "UNREADABLE"
  | "TIMED_OUT"
  | "FAILED";

export type GovernedEvidenceKind = "TEXT" | "IMAGE" | "DOCUMENT" | "VIDEO" | "AUDIO" | "OTHER";

export interface GovernedEvidenceLink {
  potential_order_id: string;
  provider_message_id: string;
  /** Loosely typed `string` (matching the generated Supabase row type) — see GovernedEvidenceKind for the canonical values. */
  evidence_kind: string;
  media_count: number;
  /** Loosely typed `string` (matching the generated Supabase row type) — see GovernedEvidenceProcessingState for the canonical values. */
  processing_state: string;
}

/** Rejects with `message` if `promise` has not settled within `ms`. Never leaves a caller hung. */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(message));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Polling reads use cooperative cancellation, not an abandoned promise race.
 * Manual/non-polling callers retain the existing timeout behavior.
 */
export async function withInboxReadTimeout<T>(
  operation: (signal?: AbortSignal) => Promise<T>,
  ms: number,
  message: string,
  parent?: AbortSignal,
  onInterrupted?: (reason: string) => void,
): Promise<T> {
  if (!parent) return withTimeout(operation(), ms, message);
  if (parent.aborted) throw new Error("Inbox refresh cancelled");

  const controller = new AbortController();
  let interruption: string | undefined;
  function onParentAbort(): void {
    interrupt("Inbox refresh cancelled");
  }
  const cleanup = () => {
    clearTimeout(timer);
    parent.removeEventListener("abort", onParentAbort);
  };
  const interrupt = (reason: string) => {
    if (interruption !== undefined) return;
    interruption = reason;
    cleanup();
    controller.abort();
    // Notify UI immediately, but keep the polling promise outstanding until
    // the real transport settles. A noncooperative transport cannot publish.
    onInterrupted?.(reason);
  };
  const timer = setTimeout(function onDeadline(): void {
    interrupt(message);
  }, ms);
  parent.addEventListener("abort", onParentAbort, { once: true });
  try {
    let result: T;
    try {
      result = await operation(controller.signal);
    } catch (error) {
      if (interruption !== undefined) throw new Error(interruption);
      throw error;
    }
    if (interruption !== undefined) throw new Error(interruption);
    return result;
  } finally {
    cleanup();
  }
}

// The empty `whatsapp_messages!...!inner()` embed is deliberately part of the
// packet query rather than a client-side filter. Historical pre-atomic stitcher
// races can leave an open packet shell after its messages are correctly claimed
// by a different packet. `!inner()` requires at least one governed child message
// without returning every child id, keeping both pagination and payload bounded.
const PACKET_SELECT = `
      id,
      contact_id,
      fragment_count,
      status,
      first_message_at,
      last_message_at,
      stitched_content,
      whatsapp_contacts!whatsapp_message_packets_contact_id_fkey (
        phone_number,
        customer_name,
        wa_contact_id
      ),
      whatsapp_messages!fk_whatsapp_messages_packet_id!inner(id)
    `;

type PacketSelectRow = {
  id: string;
  contact_id: string;
  fragment_count: number;
  status: string;
  first_message_at: string;
  last_message_at: string;
  stitched_content: unknown;
  whatsapp_contacts: {
    phone_number: string | null;
    customer_name: string | null;
    wa_contact_id: string | null;
  } | null;
};

function mapPacketRow(row: PacketSelectRow): OperatorInboxPacket {
  const contact = row.whatsapp_contacts;
  return {
    id: row.id,
    contact_id: row.contact_id,
    fragment_count: row.fragment_count,
    status: row.status,
    first_message_at: utcIso(row.first_message_at),
    last_message_at: utcIso(row.last_message_at),
    stitched_content: row.stitched_content,
    whatsapp_contacts: contact,
    customer_name: contact?.customer_name ?? "Unknown",
    phone_number: contact?.phone_number ?? "---",
    wa_contact_id: contact?.wa_contact_id ?? null,
  };
}

/** Fetch a single packet by governed UUID for deep-link selection. */
export async function fetchPacketById(packetId: string, signal?: AbortSignal): Promise<OperatorInboxPacket | null> {
  const query = supabase.from("whatsapp_message_packets").select(PACKET_SELECT).eq("id", packetId.toLowerCase());
  const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();

  if (error) throw error;
  return data ? mapPacketRow(data as unknown as PacketSelectRow) : null;
}

/**
 * Fetch one bounded, newest-first page of open packets. Always uses `.range` with an
 * explicit upper bound — callers must never request an unbounded window.
 * The inner message relation excludes zero-message legacy packet shells at the
 * database boundary, preserving stable pagination over actual conversations.
 */
export async function fetchOpenPacketsPage(offset: number, limit: number, signal?: AbortSignal): Promise<OperatorInboxPacket[]> {
  const query = supabase
    .from("whatsapp_message_packets")
    .select(PACKET_SELECT)
    .eq("status", "open")
    // Secondary tiebreaker: `last_message_at` alone isn't unique, and offset-based
    // pagination over a non-unique sort key can skip or duplicate rows across pages.
    .order("last_message_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);
  const { data, error } = await (signal ? query.abortSignal(signal) : query);

  if (error) throw error;
  return (data ?? []).map((row) => mapPacketRow(row as unknown as PacketSelectRow));
}

/** Append-only merge that keeps prior order and drops duplicates already present (by id). */
export function mergeAppendUniqueById<T extends { id: string }>(prev: T[], additions: T[]): T[] {
  const seen = new Set(prev.map((item) => item.id));
  const next = [...prev];
  for (const item of additions) {
    if (!seen.has(item.id)) {
      next.push(item);
      seen.add(item.id);
    }
  }
  return next;
}

/** Append-only merge keyed by a caller-supplied composite key (for rows without a single `id`). */
export function mergeAppendUniqueByKey<T>(prev: T[], additions: T[], keyFn: (item: T) => string): T[] {
  const seen = new Set(prev.map(keyFn));
  const next = [...prev];
  for (const item of additions) {
    const key = keyFn(item);
    if (!seen.has(key)) {
      next.push(item);
      seen.add(key);
    }
  }
  return next;
}
