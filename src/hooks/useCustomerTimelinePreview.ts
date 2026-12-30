import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { applyKeysetWindow, loadKeysetPages, type KeysetPageResult, type KeysetRequest } from "@/lib/rgs/rgsKeysetLoader";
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
 * - Cancellable: an aborted signal stops the in-flight request (where the transport honours it) and prevents any further page.
 *
 * Consistency guarantees and limits (deliberately NOT a transactional snapshot):
 *   1. The result is internally consistent per page (keyset, no duplicate or skipped row within the key order) and
 *      complete with respect to the exact count the server reported when the first page was read.
 *   2. Events committed after that moment but ordered after the cursor are included; events ordered BEFORE the cursor
 *      (back-dated or committed out of order, as `created_at = now()` is the transaction START time) are not part of
 *      this read. A re-load shows them. Rows are never duplicated.
 *   3. Deleted rows reduce the received total below the reported count and fail the read (the log is append-only, so
 *      this indicates a data problem rather than normal operation).
 *   4. A server row limit below TIMELINE_PAGE_SIZE is detected through (1) and fails the read loudly.
 * A snapshot service is not justified: the consumer is a staff-only preview of one order, re-loadable on demand.
 */
export async function loadAllOrderEvents(db: SupabaseClient, orderId: string, signal?: AbortSignal): Promise<EventRow[]> {
  const progress: PageProgress = { reportedTotal: null, received: 0 };
  const rows = await loadKeysetPages<EventRow>({
    label: "operational_events",
    pageSize: TIMELINE_PAGE_SIZE,
    getId: (r) => r.id,
    getTimestamp: (r) => r.created_at,
    fetchPage: async (request) => {
      const result = await readPage(db, orderId, request, signal);
      recordPage(progress, request, result);
      return result;
    },
  });
  assertComplete(rows, orderId, progress.reportedTotal);
  return rows;
}

type PageProgress = { reportedTotal: number | null; received: number };

function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error("Timeline read cancelled");
}

/** One page. Cancellation is checked before the request starts and after it returns, so an aborted read never starts another page. */
async function readPage(db: SupabaseClient, orderId: string, request: KeysetRequest, signal?: AbortSignal): Promise<KeysetPageResult> {
  throwIfCancelled(signal);
  const query = db.from("operational_events").select("*", { count: "exact" }).eq("order_id", orderId);
  const result = await applyKeysetWindow(signal ? query.abortSignal(signal) : query, "created_at", request);
  throwIfCancelled(signal);
  return result;
}

/** Tracks the exact count reported with the first page and enforces the ceiling as pages arrive. */
function recordPage(progress: PageProgress, request: KeysetRequest, result: KeysetPageResult): void {
  const count = (result as { count?: number | null }).count;
  if (request.phase === "timestamped" && request.after === null && typeof count === "number") progress.reportedTotal = count;
  if (Array.isArray(result.data)) progress.received += result.data.length;
  if (progress.received > TIMELINE_MAX_EVENTS) {
    throw new Error(`Order has more than ${TIMELINE_MAX_EVENTS} timeline events; the preview cannot show a complete history.`);
  }
}

function assertComplete(rows: EventRow[], orderId: string, reportedTotal: number | null): void {
  if (rows.some((r) => r.order_id !== orderId)) throw new Error("Timeline read returned an event for another order");
  if (reportedTotal === null) throw new Error("Timeline read could not verify completeness (no row count returned)");
  if (rows.length < reportedTotal) throw new Error(`Timeline read incomplete: received ${rows.length} of ${reportedTotal} events`);
}

/**
 * Read-only staff preview — SELECT operational_events by order_id only.
 */
export function useCustomerTimelinePreview() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [projection, setProjection] = useState<CustomerTimelineProjectionResult | null>(null);
  const [publicContract, setPublicContract] = useState<CustomerTimelinePublicContract | null>(null);

  // Only the most recent request may publish, and starting a new one (or unmounting) CANCELS the previous read so it
  // stops issuing pages; its result, success or failure, is discarded either way.
  const latestRequest = useRef(0);
  const inFlight = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      latestRequest.current += 1;
      inFlight.current?.abort();
      inFlight.current = null;
    },
    [],
  );

  const loadByOrderId = useCallback(async (orderId: string, publicOrderRef?: string) => {
    const trimmed = orderId.trim();
    if (!trimmed) {
      latestRequest.current += 1; // also supersedes (and cancels) any read still in flight
      inFlight.current?.abort();
      inFlight.current = null;
      setLoading(false);
      setError("Enter an order ID");
      return;
    }
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    const requestId = ++latestRequest.current;
    const isLatest = () => requestId === latestRequest.current;
    setLoading(true);
    setError(null);
    try {
      const data = await loadAllOrderEvents(operationalDb, trimmed, controller.signal);
      if (!isLatest()) return;
      if (data.length === 0) {
        setError("No recorded events for this order, so no status can be shown.");
        setProjection(null);
        setPublicContract(null);
        return;
      }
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
      if (isLatest()) {
        inFlight.current = null;
        setLoading(false);
      }
    }
  }, []);

  return { loading, error, projection, publicContract, loadByOrderId };
}
