import { useCallback, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import {
  projectCustomerTimelineFromEvents,
  toCustomerTimelinePublicContract,
  type CustomerTimelineProjectionResult,
  type CustomerTimelinePublicContract,
} from "@/lib/customer-timeline";
import type { OperationalStoreEventRecord } from "@/lib/operational-events/operationalEventTypes";

const operationalDb = supabase as unknown as SupabaseClient;

export type EventRow = {
  id: string;
  event_type: string;
  entity_type: string;
  entity_id: string;
  order_id: string | null;
  customer_id: string | null;
  queue_item_id: string | null;
  actor_id: string | null;
  actor_role: string | null;
  actor_department: string | null;
  visibility: string;
  severity: string;
  title: string;
  message: string | null;
  reason_code: string | null;
  reason_text: string | null;
  metadata: Record<string, unknown>;
  correlation_id: string;
  idempotency_key: string | null;
  created_at: string;
};

function mapEventRow(row: EventRow): OperationalStoreEventRecord {
  return {
    id: row.id,
    eventType: row.event_type as OperationalStoreEventRecord["eventType"],
    entityType: row.entity_type,
    entityId: row.entity_id,
    orderId: row.order_id,
    customerId: row.customer_id,
    queueItemId: row.queue_item_id,
    actorId: row.actor_id,
    actorRole: row.actor_role,
    actorDepartment: row.actor_department,
    visibility: row.visibility as OperationalStoreEventRecord["visibility"],
    severity: row.severity as OperationalStoreEventRecord["severity"],
    title: row.title,
    message: row.message,
    reasonCode: row.reason_code,
    reasonText: row.reason_text,
    metadata: row.metadata ?? {},
    correlationId: row.correlation_id,
    idempotencyKey: row.idempotency_key,
    createdAt: row.created_at,
  };
}

/** Rows per request. PostgREST caps responses, so a full order history is read page by page. */
export const TIMELINE_PAGE_SIZE = 500;
/** Hard ceiling for one order. Beyond this the preview fails loudly instead of showing a partial history. */
export const TIMELINE_MAX_EVENTS = 5000;

/**
 * Reads every operational event of one order in chronological order (created_at, then id for a
 * deterministic tie-break). The projection derives the CURRENT status from the newest events, so a
 * silently truncated tail would show a wrong status; exceeding the ceiling therefore throws.
 */
export async function loadAllOrderEvents(db: SupabaseClient, orderId: string): Promise<EventRow[]> {
  const rows: EventRow[] = [];
  for (let from = 0; from < TIMELINE_MAX_EVENTS; from += TIMELINE_PAGE_SIZE) {
    const { data, error } = await db
      .from("operational_events")
      .select("*")
      .eq("order_id", orderId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + TIMELINE_PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as EventRow[];
    rows.push(...page);
    if (page.length < TIMELINE_PAGE_SIZE) return rows;
  }
  throw new Error(`Order has more than ${TIMELINE_MAX_EVENTS} timeline events; the preview cannot show a complete history.`);
}

/**
 * Read-only staff preview — SELECT operational_events by order_id only.
 */
export function useCustomerTimelinePreview() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [projection, setProjection] = useState<CustomerTimelineProjectionResult | null>(null);
  const [publicContract, setPublicContract] = useState<CustomerTimelinePublicContract | null>(null);

  const loadByOrderId = useCallback(async (orderId: string, publicOrderRef?: string) => {
    const trimmed = orderId.trim();
    if (!trimmed) {
      setError("Enter an order ID");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await loadAllOrderEvents(operationalDb, trimmed);
      const events = data.map(mapEventRow);
      const result = projectCustomerTimelineFromEvents({ orderId: trimmed, events });
      setProjection(result);
      setPublicContract(toCustomerTimelinePublicContract(result, publicOrderRef ?? null));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load timeline");
      setProjection(null);
      setPublicContract(null);
    } finally {
      setLoading(false);
    }
  }, []);

  return { loading, error, projection, publicContract, loadByOrderId };
}
