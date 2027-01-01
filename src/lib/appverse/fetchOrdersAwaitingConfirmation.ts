import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { AttentionItem } from "./attentionStrip";

const NAMED_ORDERS = 3;
const READ_FAILED = "Orders waiting to be confirmed could not be loaded. Check Order Management directly.";

/** One Home card for all submitted orders, so a long queue is counted rather than cut off. */
export async function fetchOrdersAwaitingConfirmation(
  client: SupabaseClient<Database>,
): Promise<{ items: AttentionItem[]; error: string | null }> {
  try {
    const { data, error, count } = await client
      .from("orders")
      .select("id, order_number, created_at", { count: "exact" })
      .eq("status", "submitted")
      .order("created_at", { ascending: true })
      .limit(NAMED_ORDERS);
    if (error) return { items: [], error: READ_FAILED };

    const rows = data ?? [];
    const total = count ?? rows.length;
    if (total === 0 || rows.length === 0) return { items: [], error: null };

    const names = rows.map((row) => row.order_number ?? `Order ${row.id.slice(0, 8)}`).join(", ");
    const more = total - rows.length;
    return {
      items: [
        {
          id: "orders-awaiting-confirmation",
          kind: "routine_followup",
          recordLabel: `${String(total)} ${total === 1 ? "order" : "orders"} waiting to be confirmed`,
          reason: more > 0 ? `${names} and ${String(more)} more` : names,
          accountableOwnerId: "sales-operations",
          accountableOwnerLabel: "Sales or operations",
          hardStop: false,
          slaBreached: false,
          dueAt: null,
          openedAt: rows[0].created_at ?? new Date().toISOString(),
          newlyAssigned: false,
          pinned: true,
          primaryAction: { label: "Confirm orders", to: "/admin/order-management?view=confirm" },
        },
      ],
      error: null,
    };
  } catch {
    return { items: [], error: READ_FAILED };
  }
}
