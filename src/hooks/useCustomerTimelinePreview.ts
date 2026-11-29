import { useCallback, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { applyKeysetWindow, loadKeysetPages } from "@/lib/rgs/rgsKeysetLoader";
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

/** Rows per request. Must stay at or below the API's max-rows (Supabase default 1000); verified at runtime below. */
export const TIMELINE_PAGE_SIZE = 500;
/**
 * Hard ceiling for ONE order's history. An order produces tens of events (queue, scan, dispatch, complaint
 * milestones); 5,000 is two orders of magnitude above anything realistic and bounds this staff preview to about
 * ten requests and a few MB. Exactly 5,000 events is allowed; 5,001 fails loudly instead of showing a partial history.
 */
export const TIMELINE_MAX_EVENTS = 5000;

/**
 * Reads every operational event of one order, oldest first (created_at, then id), with the fail-closed keyset loader.
 *
 * - Keyset, not offset: offsets over a live log can skip or duplicate rows when events commit during the read.
 * - The projection derives the CURRENT status from the newest events, so a truncated tail would show a wrong status:
 *   the read throws on any error, malformed/duplicate/non-monotonic page, ceiling breach, foreign-order row, or when
 *   fewer rows were returned than the server reported (effective server row limit lower than the page size).
 * - operational_events.created_at is NOT NULL, so the loader's trailing null-timestamp phase is an empty request.
 */
export async function loadAllOrderEvents(db: SupabaseClient, orderId: string): Promise<EventRow[]> {
  let reportedTotal: number | null = null;
  let received = 0;
  const rows = await loadKeysetPages<EventRow>({
    label: "operational_events",
    pageSize: TIMELINE_PAGE_SIZE,
    getId: (r) => r.id,
    getTimestamp: (r) => r.created_at,
    fetchPage: async (request) => {
      const result = await applyKeysetWindow(
        db.from("operational_events").select("*", { count: "exact" }).eq("order_id", orderId),
        "created_at",
        request,
      );
      const count = (result as { count?: number | null }).count;
      if (request.phase === "timestamped" && request.after === null && typeof count === "number") reportedTotal = count;
      if (Array.isArray(result.data)) {
        received += result.data.length;
        if (received > TIMELINE_MAX_EVENTS) {
          throw new Error(`Order has more than ${TIMELINE_MAX_EVENTS} timeline events; the preview cannot show a complete history.`);
        }
      }
      return result;
    },
  });
  if (rows.some((r) => r.order_id !== orderId)) throw new Error("Timeline read returned an event for another order");
  if (reportedTotal === null) throw new Error("Timeline read could not verify completeness (no row count returned)");
  if (rows.length < reportedTotal) {
    throw new Error(`Timeline read incomplete: received ${rows.length} of ${reportedTotal} events`);
  }
  return rows;
}

/**
 * Read-only staff preview — SELECT operational_events by order_id only.
 */
export function useCustomerTimelinePreview() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [projection, setProjection] = useState<CustomerTimelineProjectionResult | null>(null);
  const [publicContract, setPublicContract] = useState<CustomerTimelinePublicContract | null>(null);

  // Only the most recent request may publish: a superseded (older) read, whether it succeeds or fails, is discarded.
  const latestRequest = useRef(0);

  const loadByOrderId = useCallback(async (orderId: string, publicOrderRef?: string) => {
    const trimmed = orderId.trim();
    if (!trimmed) {
      latestRequest.current += 1; // also supersedes any read still in flight
      setLoading(false);
      setError("Enter an order ID");
      return;
    }
    const requestId = ++latestRequest.current;
    const isLatest = () => requestId === latestRequest.current;
    setLoading(true);
    setError(null);
    try {
      const data = await loadAllOrderEvents(operationalDb, trimmed);
      if (!isLatest()) return;
      const events = data.map(mapEventRow);
      const result = projectCustomerTimelineFromEvents({ orderId: trimmed, events });
      setProjection(result);
      setPublicContract(toCustomerTimelinePublicContract(result, publicOrderRef ?? null));
    } catch (e) {
      if (!isLatest()) return;
      setError(e instanceof Error ? e.message : "Failed to load timeline");
      setProjection(null);
      setPublicContract(null);
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, []);

  return { loading, error, projection, publicContract, loadByOrderId };
}
