import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { fetchOrderPriorityOwnerSlaFactsBatch } from "@/lib/order-priority-owner-sla/orderPriorityOwnerSlaClient";
import { mapOrderDispatchDisplayItems } from "./orderDispatchAttentionAdapter";
import type { AttentionItem } from "./attentionStrip";

/**
 * Orders in these `orders.status` values are not yet a committed order
 * (draft/cart) or have already left the dispatch pipeline (cancelled/
 * closed/delivered), so they never need dispatch attention. This subset is
 * read off the full, already-verified ORDER_LOCATOR_RAW_STATUSES enum in
 * src/utils/orderTrace.ts, not invented here.
 */
const NON_ACTIONABLE_ORDER_STATUSES = ["draft", "cart", "cancelled", "closed", "delivered"] as const;

/** Bounds the candidate read -- see sourceReadWarnings for truncation. */
const MAX_CANDIDATE_ORDERS = 1000;

export const TRIAGE_PRODUCER_UNAVAILABLE = "Saved triage priorities are unavailable until Core exposes the authorized ops_triage_items read contract. Showing verified order dispatch warnings only.";

export interface OrderDispatchAttentionItemsResult {
  items: AttentionItem[];
  /** Non-null means one or more domains are unavailable; items may contain verified order warnings. */
  error: string | null;
}

/**
 * Reads real `orders` rows that are still in the dispatch pipeline, projects
 * their real priority/owner/SLA facts (Point74, already live and tested),
 * and surfaces only the ones whose own workflow state needs attention
 * (panic priority or an already-breached SLA) as AttentionItems.
 *
 * This is one domain of the H01 attention strip. Finance hold, production
 * blocker, stock/reservation risk, packing/gate exception, and WhatsApp/
 * support SLA are separate domains not wired yet.
 */
export async function fetchOrderDispatchAttentionItems(
  client: SupabaseClient<Database>,
): Promise<OrderDispatchAttentionItemsResult> {
  try {
    const { data: candidates, error: candidatesError, count } = await client
      .from("orders")
      .select("id, order_number, created_at", { count: "exact" })
      .not("status", "in", `(${NON_ACTIONABLE_ORDER_STATUSES.join(",")})`)
      .order("created_at", { ascending: false })
      .limit(MAX_CANDIDATE_ORDERS);

    if (candidatesError) {
      return { items: [], error: "Order dispatch warnings could not be read. The authorized Core triage producer read contract is also unavailable." };
    }

    const rows = (candidates ?? []) as Array<{
      id: string;
      order_number: string | null;
      created_at: string | null;
    }>;
    const warnings: string[] = [];
    if ((typeof count === "number" && count > rows.length) ||
        (typeof count !== "number" && rows.length >= MAX_CANDIDATE_ORDERS)) {
      warnings.push("Dispatch order read is incomplete; older orders may still require attention.");
    }
    if (rows.length === 0) return { items: [], error: warnings.join(" ") || null };

    const metaByOrderId = new Map(rows.map((row) => [row.id, row]));
    const factsByOrderId = await fetchOrderPriorityOwnerSlaFactsBatch(
      rows.map((row) => row.id),
      undefined,
      () => {
        warnings.push("Commercial dispatch dates could not be read; SLA warnings may be incomplete.");
      },
    );
    if (rows.some((row) => !factsByOrderId.has(row.id))) {
      warnings.push("Some orders could not be projected; dispatch warnings may be incomplete.");
    }

    const items = mapOrderDispatchDisplayItems(
      [...factsByOrderId.values()].map((facts) => ({
        facts,
        orderNumber: metaByOrderId.get(facts.orderId)?.order_number ?? null,
        createdAt: metaByOrderId.get(facts.orderId)?.created_at ?? null,
      })),
    );

    return { items, error: warnings.join(" ") || null };
  } catch {
    return { items: [], error: "Order dispatch warnings could not be read. The authorized Core triage producer read contract is also unavailable." };
  }
}
