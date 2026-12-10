import type { AttentionItem } from "./attentionStrip";

export interface OrderDispatchAttentionItemsResult {
  items: AttentionItem[];
  /** null = resolved; any missing authorization/contract is surfaced explicitly. */
  error: string | null;
}

/**
 * Core stores triage identity in `ops_triage_items.id` and revokes authenticated
 * table reads. The approved snooze/recall functions do not expose the producer
 * records, so Central must not synthesize AttentionItem identity from order IDs.
 * This remains visibly unavailable until Core ships an authorized list/read
 * projection that returns producer IDs and the fields required by the strip.
 */
export async function fetchOrderDispatchAttentionItems(): Promise<OrderDispatchAttentionItemsResult> {
  return {
    items: [],
    error: "Triage priorities are unavailable until Core exposes the authorized ops_triage_items read contract.",
  };
}
