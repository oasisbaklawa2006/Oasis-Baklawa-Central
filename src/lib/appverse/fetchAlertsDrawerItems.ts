import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export interface AlertsDrawerItem {
  id: string;
  eventType: string | null;
  messageBody: string | null;
  createdAt: string | null;
}

export interface AlertsDrawerItemsResult {
  items: AlertsDrawerItem[];
  /** null = query failed or hasn't resolved yet -- never coerce to []. */
  error: string | null;
}

/**
 * H07 (Alerts drawer) "Needs action" feed. Reads the same real
 * `notification_outbox` critical/pending-or-failed rows PanicAlertBanner
 * already surfaces as an ambient banner -- this is the on-demand, openable
 * counterpart, so it does a single fetch per open rather than the banner's
 * continuous poll.
 */
export async function fetchAlertsDrawerItems(
  client: SupabaseClient<Database>,
): Promise<AlertsDrawerItemsResult> {
  try {
    const { data, error } = await client
      .from("notification_outbox")
      .select("id, message_body, event_type, created_at")
      .eq("priority", "critical")
      .in("status", ["pending", "failed"])
      .order("created_at", { ascending: false })
      .limit(20);

    if (error) {
      return { items: [], error: error.message ?? "notification_outbox read failed" };
    }

    const rows = (data ?? []) as Array<{
      id: string;
      message_body: string | null;
      event_type: string | null;
      created_at: string | null;
    }>;

    return {
      items: rows.map((row) => ({
        id: row.id,
        eventType: row.event_type,
        messageBody: row.message_body,
        createdAt: row.created_at,
      })),
      error: null,
    };
  } catch (err) {
    return { items: [], error: err instanceof Error ? err.message : "notification_outbox read failed" };
  }
}
