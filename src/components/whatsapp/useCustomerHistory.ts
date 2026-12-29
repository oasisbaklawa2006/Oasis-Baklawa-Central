import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { utcIso } from "@/lib/wa-governance/utcTimestamp";
import { fetchRepliesForPacketIdsBatch } from "./operatorInboxReplies";
import type { Message } from "./operatorInboxTypes";

/** Newest messages shown for one customer; older ones stay in their own queue entries. */
const HISTORY_LIMIT = 200;

/**
 * Everything one customer sent and was sent, across all their queue entries. For reading only: the open
 * case, its status and its replies still come from the selected entry.
 */
export function useCustomerHistory(contactId: string | null | undefined, refreshKey: number): Message[] {
  const [history, setHistory] = useState<{ contactId: string; messages: Message[] } | null>(null);

  useEffect(() => {
    if (!contactId) return;
    const run = { cancelled: false };
    void (async () => {
      try {
        const { data, error } = await supabase
          .from("whatsapp_messages")
          .select("id, content, message_type, direction, created_at, packet_sequence, status, provider, provider_message_id, media_url, packet_id")
          .eq("contact_id", contactId)
          .order("created_at", { ascending: false })
          .limit(HISTORY_LIMIT);
        if (error) throw error;
        const inbound = ((data ?? []) as unknown as Message[]).map((m) => ({
          ...m,
          created_at: utcIso(m.created_at),
        }));
        const packetIds = [...new Set(inbound.map((m) => m.packet_id).filter((id): id is string => Boolean(id)))];
        const { byPacket } = await fetchRepliesForPacketIdsBatch(packetIds);
        if (!run.cancelled) setHistory({ contactId, messages: [...inbound, ...[...byPacket.values()].flat()] });
      } catch (err) {
        // The open entry's own messages still show.
        console.warn("[OperatorInbox] customer history:", err);
      }
    })();
    return () => {
      run.cancelled = true;
    };
  }, [contactId, refreshKey]);

  return history && history.contactId === contactId ? history.messages : [];
}
