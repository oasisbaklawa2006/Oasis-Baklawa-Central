import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { transfersForBatch } from "@/lib/rgs/scanBatch";
import { AlertTriangle, RefreshCw, Truck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { productionGovernedRpc } from "@/lib/production-lifecycle";
import { HandToDispatchPanel } from "@/components/dispatch/HandToDispatchPanel";
import { coverReservationFromStock } from "@/lib/rgs/coverReservation";
import { productionPriority } from "@/lib/production-lifecycle/productionPriority";
import { rgsGovernedRpc } from "@/lib/rgsGovernedRpc";
import { factoryOrderLineReference, isFactoryJobForLine, resolveFactoryLineReservations, isLegacyReservation, isTerminalReservation, isUnresolvedLegacyReservation } from "@/lib/rgs/factoryOrderLineage";
import { parseRgsConversion, type RgsConversion } from "@/lib/rgs/orderPackConversion";
import { calculateOpenRgsReservationShortage } from "@/lib/rgs/openReservationShortage";
import { applyKeysetWindow, compareTimestamps, loadKeysetPages, loadTableByKeyset, RGS_KEYSET_DEFAULT_PAGE_SIZE } from "@/lib/rgs/rgsKeysetLoader";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

// Temporary typed boundary for live Phase 2 relations pending regenerated
// project-wide Supabase definitions.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const operationsDb = supabase as unknown as { from: (relation: string) => any };

type Availability = {
  product_id: string;
  sku: string;
  store_code: string;
  available_for_b2b_qty: number;
  reserved_qty: number;
  unavailable_qty: number;
  updated_at: string;
};
type Demand = {
  id: string;
  order_id: string;
  product_id: string | null;
  quantity: number;
  actual_packed_qty: number | null;
  production_status: string | null;
  department: string | null;
  order: { id: string; order_number?: string | null; status: string; created_at: string | null; requested_dispatch_date: string | null; company: { business_name: string } | null } | null;
  product: { id: string; name: string; sku: string | null; production_department: string | null } | null;
};
type ProductionJob = {
  id: string;
  order_item_id: string | null;
  order_id: string | null;
  product_id: string | null;
  department: string;
  reservation_id: string | null;
  assigned_qty: number;
  produced_qty: number | null;
  batch_number: string | null;
  priority: string;
  stage: string;
  status: string;
  created_at: string | null;
};
type Transfer = { sku?: string | null;
  id: string;
  job_id: string;
  product_id: string | null;
  quantity: number;
  declared_qty: number | null;
  received_qty: number | null;
  accepted_qty: number | null;
  rejected_qty: number | null;
  hold_qty: number | null;
  status: string | null;
  batch_number: string | null;
  rgs_notified: boolean | null;
  created_at: string | null;
};
type Reservation = {
  id: string;
  order_id: string | null;
  product_id: string | null;
  sku: string;
  requested_qty: number;
  reserved_qty: number;
  fulfilled_qty: number;
  released_qty: number;
  reservation_status: string;
  location_code: string;
  demand_reference: string | null;
  created_at: string | null;
};
type IssueEvent = {
  id: string;
  reservation_id: string;
  product_id: string | null;
  sku: string;
  issued_qty: number;
  acknowledged_qty: number | null;
  status: string;
  destination_type: string;
  destination_reference: string | null;
  source_location: string;
  issued_at: string | null;
};
type DemandState = Demand & {
  sku: string;
  requestedQty: number;
  conversion: RgsConversion | null;
  availableQty: number;
  /** Packs of this line not yet held for it, even when free stock could cover them. */
  unheldQty: number;
  shortageQty: number;
  jobs: ProductionJob[];
  reservations: Reservation[];
  ambiguousLegacyLineage: boolean;
};
type QueueFilter = "shortages" | "production" | "receipts" | "all";
const destinationTypes = ["b2b", "pna", "outlet", "internal"] as const;

type GovernedRpcError = { message: string } | null;
async function callGovernedRpc(fn: string, args: Record<string, unknown>): Promise<GovernedRpcError> {
  const { error } = await rgsGovernedRpc.rpc(fn, args);
  return error;
}

const openJobStatuses = new Set(["pending", "accepted", "in_production", "paused"]);
const activeOrderStatuses = ["approved", "in_production", "manufacturing", "partial_ready"];

type ParentOrderRow = {
  id: string;
  status: string;
  created_at: string | null;
  order_number?: string | null;
  requested_dispatch_date?: string | null;
  company: { business_name: string } | null;
};
type OrderLineRow = Omit<Demand, "order">;

const ORDER_LINE_ORDER_CHUNK = 100;
const ORDER_LINE_COLUMNS =
  "id, order_id, product_id, quantity, actual_packed_qty, production_status, department, product:products(id, name, sku, production_department)";

/**
 * The RGS intake is backed by canonical order_items and original line IDs,
 * not a synthetic Factory order ledger.
 *   1. Active parent orders are read with a composite keyset cursor
 *      (orders.created_at, orders.id); NULL created_at orders are read in an
 *      explicit second phase.
 *   2. Their lines are read separately, in chunks of order ids, with a keyset
 *      cursor on the unique order_items.id (never an embedded array whose size
 *      a server row limit could silently truncate).
 *   3. The complete snapshot is sorted globally by (orders.created_at,
 *      order_items.id), NULL created_at last.
 * Any failed, malformed, duplicate or non-monotonic page, or a line whose order
 * was not loaded, rejects the whole snapshot (never a silent partial intake).
 */
export async function fetchAllRgsFactoryOrderLines(
  db: typeof operationsDb,
  pageSize = RGS_KEYSET_DEFAULT_PAGE_SIZE,
): Promise<Demand[]> {
  const orders = await loadKeysetPages<ParentOrderRow>({
    label: "Factory order line",
    pageSize,
    getId: (row) => row.id,
    getTimestamp: (row) => row.created_at,
    fetchPage: (request) => applyKeysetWindow(
      db.from("orders")
        .select("id, order_number, status, created_at, requested_dispatch_date, company:companies(business_name)")
        .in("status", activeOrderStatuses),
      "created_at",
      request,
    ),
  });
  const orderById = new Map(orders.map((order) => [order.id, order] as const));

  const lines: Demand[] = [];
  const seenLineIds = new Set<string>();
  for (let start = 0; start < orders.length; start += ORDER_LINE_ORDER_CHUNK) {
    const orderIds = orders.slice(start, start + ORDER_LINE_ORDER_CHUNK).map((order) => order.id);
    const chunk = await loadKeysetPages<OrderLineRow>({
      label: "Factory order line items",
      pageSize,
      idOnly: true,
      getId: (row) => row.id,
      getTimestamp: () => null,
      fetchPage: (request) => applyKeysetWindow(
        db.from("order_items").select(ORDER_LINE_COLUMNS).in("order_id", orderIds),
        "id",
        request,
      ),
    });
    for (const line of chunk) {
      const order = orderById.get(line.order_id);
      if (!order || !orderIds.includes(line.order_id) || seenLineIds.has(line.id)) {
        throw new Error("Factory intake source changed during pagination; reload required");
      }
      seenLineIds.add(line.id);
      lines.push({ ...line, order: { id: order.id, order_number: order.order_number ?? null, status: order.status, created_at: order.created_at, requested_dispatch_date: order.requested_dispatch_date ?? null, company: order.company ?? null } });
    }
  }
  return lines.sort((a, b) => {
    const at = a.order?.created_at ?? null, bt = b.order?.created_at ?? null;
    if (at !== bt) {
      if (at === null) return 1;
      if (bt === null) return -1;
      const byTime = compareTimestamps(at, bt);
      if (byTime !== 0) return byTime;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

type PillTone = "good" | "warn" | "bad" | "plain";
const PILL: Record<PillTone, string> = { good: "bg-[#DDF0E3] text-[#1B6B41]", warn: "bg-[#FFEEC7] text-[#865200]", bad: "bg-[#FBDDD9] text-[#A3221B]", plain: "bg-[#EEEAE0] text-[#3A352D]" };
const PILL_CLASS = new Map<string, string>(Object.entries(PILL));
const QUEUE_FILTERS: [QueueFilter, PillTone][] = [["shortages", "bad"], ["production", "warn"], ["receipts", "good"], ["all", "plain"]];
const PANEL = "rounded-xl border border-[#E3DCCB] bg-[#FFFEFA] p-5";
const EYEBROW = "text-xs font-semibold uppercase text-[#8A6414]";
const QUEUE_GRID = "grid-cols-3 gap-2 px-2 sm:grid-cols-[1.1fr_1.5fr_44px_52px_52px_128px] sm:gap-3";
const SCREENS = [["Ready stock", "/admin/ready-goods-stock"], ["Demand planner", "/admin/production-demand-planner"], ["Day closing", "/admin/ready-goods-day-close"], ["Reports and audit", "/admin/ready-goods-reports"]] as const;

/** RGS is the business-facing alias of the canonical FINISHED_GOODS store. */
export default function ReadyGoodsStore() {
  const [availability, setAvailability] = useState<Availability[]>([]);
  const [demand, setDemand] = useState<Demand[]>([]);
  const [jobs, setJobs] = useState<ProductionJob[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [issueEvents, setIssueEvents] = useState<IssueEvent[]>([]);
  const [filter, setFilter] = useState<QueueFilter>("shortages");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scanCode, setScanCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [conversions, setConversions] = useState<Record<string, RgsConversion>>({});

  // Core owns the conversion. An unavailable or stale preview cannot authorize allocation.
  useEffect(() => {
    let cancelled = false;
    setConversions({});
    const next: Record<string, RgsConversion> = {};
    let batches: Promise<unknown> = Promise.resolve();
    for (let offset = 0; offset < demand.length; offset += 8) {
      batches = batches.then(() => {
        if (cancelled) return;
        return Promise.all(demand.slice(offset, offset + 8).map((row) => {
          const quantity = Math.max(Number(row.quantity) - Number(row.actual_packed_qty ?? 0), 0);
          if (!row.product_id || quantity <= 0) return Promise.resolve();
          return Promise.resolve()
            .then(() => rgsGovernedRpc.rpc("preview_rgs_order_conversion_v1", {
              p_order_item_id: row.id, p_quantity: quantity,
            }))
            .then(({ data, error: previewError }) => {
              next[row.id] = parseRgsConversion(previewError ? null : data);
            })
            .catch(() => {
              next[row.id] = parseRgsConversion(null);
            });
        }));
      });
    }
    void batches
      .then(() => { if (!cancelled) setConversions(next); })
      .catch(() => { if (!cancelled) setConversions({}); });
    return () => { cancelled = true; };
  }, [demand]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [availabilityResult, demandResult, jobsResult, transfersResult, reservationsResult, issueEventsResult] = await Promise.all([
        operationsDb.from("b2b_order_availability")
          .select("product_id, sku, store_code, available_for_b2b_qty, reserved_qty, unavailable_qty, updated_at")
          .eq("store_code", "FINISHED_GOODS")
          .order("sku", { ascending: true }),
        fetchAllRgsFactoryOrderLines(operationsDb).then((data) => ({ data, error: null })),
        // Fail-closed keyset pages (created_at/issued_at, id): no .limit() caps.
        loadTableByKeyset<ProductionJob>(operationsDb, "production_jobs",
          "id, order_item_id, order_id, product_id, department, reservation_id, assigned_qty, produced_qty, batch_number, priority, stage, status, created_at",
          { column: "created_at", get: (row) => row.created_at }).then((data) => ({ data, error: null })),
        loadTableByKeyset<Transfer>(operationsDb, "production_rgs_transfers",
          "id, job_id, product_id, sku, quantity, declared_qty, received_qty, accepted_qty, rejected_qty, hold_qty, status, batch_number, rgs_notified, created_at",
          { column: "created_at", get: (row) => row.created_at }).then((data) => ({ data, error: null })),
        loadTableByKeyset<Reservation>(operationsDb, "inventory_reservations",
          "id, order_id, product_id, sku, requested_qty, reserved_qty, fulfilled_qty, released_qty, reservation_status, location_code, demand_reference, created_at",
          { column: "created_at", get: (row) => row.created_at }).then((data) => ({ data, error: null })),
        loadTableByKeyset<IssueEvent>(operationsDb, "rgs_issue_events",
          "id, reservation_id, product_id, sku, issued_qty, acknowledged_qty, status, destination_type, destination_reference, source_location, issued_at",
          { column: "issued_at", get: (row) => row.issued_at }).then((data) => ({ data, error: null })),
      ]);
      const failed = [
        ["availability", availabilityResult.error],
        ["demand", demandResult.error],
        ["production_jobs", jobsResult.error],
        ["production_rgs_transfers", transfersResult.error],
        ["inventory_reservations", reservationsResult.error],
        ["rgs_issue_events", issueEventsResult.error],
      ].find((entry) => entry[1]);
      if (failed) {
        const [contract, cause] = failed;
        const detail = cause && typeof cause === "object" && "message" in cause
          ? String((cause as { message?: unknown }).message ?? "Unknown data error")
          : String(cause ?? "Unknown data error");
        throw new Error(`${contract}: ${detail}`);
      }
      const nextDemand = (demandResult.data ?? []) as Demand[];
      setAvailability((availabilityResult.data ?? []) as Availability[]);
      setDemand(nextDemand);
      setJobs((jobsResult.data ?? []) as ProductionJob[]);
      setTransfers((transfersResult.data ?? []) as Transfer[]);
      setReservations((reservationsResult.data ?? []) as Reservation[]);
      setIssueEvents((issueEventsResult.data ?? []) as IssueEvent[]);
      setSelectedId((current) => current && nextDemand.some((row) => row.id === current) ? current : nextDemand[0]?.id ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unexpected RGS data error");
      setAvailability([]);
      setDemand([]);
      setJobs([]);
      setTransfers([]);
      setReservations([]);
      setIssueEvents([]);
      setSelectedId(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Best-effort: surface any handover still awaiting RGS acknowledgement on
  // the existing CMD War Room / Execution Command Center escalation board
  // (emit_rgs_handover_escalations is idempotent per transfer+status, so a
  // repeat call on every page load never duplicates an event). Failures here
  // must never block or error the RGS screen itself.
  useEffect(() => {
    rgsGovernedRpc.rpc("emit_rgs_handover_escalations", {}).catch(() => {});
  }, []);

  const [acting, setActing] = useState<string | null>(null);
  const [receiptQtyById, setReceiptQtyById] = useState<Record<string, string>>({});
  const [acceptQtyById, setAcceptQtyById] = useState<Partial<Record<string, { accepted: string; rejected: string; hold: string }>>>({});
  const [pickQtyById, setPickQtyById] = useState<Record<string, string>>({});
  const [issueById, setIssueById] = useState<Partial<Record<string, { qty: string; destinationType: string; destinationRef: string }>>>({});
  const [releaseById, setReleaseById] = useState<Partial<Record<string, { qty: string; reason: string }>>>({});
  const [ackQtyById, setAckQtyById] = useState<Record<string, string>>({});

  const handleAllocateAndRouteShortage = useCallback(async (row: DemandState) => {
    if (!row.product_id) { toast.error("Demand line has no product mapped"); return; }
    if (row.conversion?.conversion_status !== "CONFIRMED") {
      toast.error("Configure the SKU primary pack weight and commercial UOM before allocation");
      return;
    }
    if (row.ambiguousLegacyLineage) {
      toast.error("This SKU has unassigned historical RGS reservations; reconcile exact order lines before allocating again");
      return;
    }
    setActing(row.id);
    try {
      const reserveArgs = {
        p_reservation_number: `RGS-ORDER-LINE-${row.id}`,
        p_order_id: row.order_id,
        p_product_id: row.product_id,
        p_sku: row.sku,
        p_requested_qty: row.requestedQty,
        p_source_department: "B2B",
        // Stable Core correlation and exact SO-line reference make retries safe.
        p_correlation_id: `rgs-order-line:${row.id}`,
        p_demand_source_type: "b2b",
        p_demand_reference: factoryOrderLineReference(row.id),
        p_location_code: "FINISHED_GOODS",
      };
      const { data: reservation, error: reserveError } = await rgsGovernedRpc.rpc("reserve_rgs_stock", reserveArgs);
      if (reserveError) { toast.error(reserveError.message || "Could not reserve stock"); return; }

      if (!reservation || typeof reservation.id !== "string" || !reservation.id) {
        throw new Error("Core did not confirm an RGS reservation; shortage routing stopped");
      }
      // An existing reservation comes back unchanged, so stock that arrived since then is added to it here.
      const covered = await coverReservationFromStock(reservation.id);
      if (covered.error) { toast.error(covered.error); return; }
      if (covered.reservation) Object.assign(reservation, covered.reservation);
      // Core already decrements reserved_qty on release. released_qty is audit
      // history, not additional coverage; subtracting it hides open demand.
      const shortage = calculateOpenRgsReservationShortage(reservation);
      if (shortage <= 0) {
        toast.success(`Reserved ${row.sku} in full from RGS stock`);
        void load();
        return;
      }

      const department = row.product?.production_department;
      if (!department) {
        toast.warning(`Reserved what was available; ${shortage} short with no production department mapped for ${row.sku}`);
        void load();
        return;
      }
      const shortageResult = await productionGovernedRpc.createShortageDemand({
        p_reservation_id: String(reservation?.id ?? ""),
        p_department: String(department),
        p_priority: productionPriority(row.order?.requested_dispatch_date),
      });
      if (shortageResult.error) { toast.error(shortageResult.error.message || "Could not route shortage to production"); return; }
      toast.success(`Reserved what was available; routed ${shortage} short of ${row.sku} to Production`);
      void load();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not reconcile RGS shortage");
    } finally {
      setActing(null);
    }
  }, [load]);

  const handleRecordReceipt = useCallback(async (transfer: Transfer) => {
    const qty = Number(receiptQtyById[transfer.id]);
    if (!qty || qty < 0) { toast.error("Enter a valid received quantity"); return; }
    setActing(transfer.id);
    const error = await callGovernedRpc("record_rgs_receipt", {
      p_transfer_id: transfer.id,
      p_received_qty: qty,
      p_correlation_id: crypto.randomUUID(),
    });
    if (error) toast.error(error.message || "Could not record receipt");
    else { toast.success("Physical receipt recorded; awaiting acceptance"); void load(); }
    setActing(null);
  }, [receiptQtyById, load]);

  const handleAcceptReceipt = useCallback(async (transfer: Transfer) => {
    const entry = acceptQtyById[transfer.id];
    const accepted = Number(entry?.accepted ?? 0);
    const rejected = Number(entry?.rejected ?? 0);
    const hold = Number(entry?.hold ?? 0);
    if (accepted + rejected + hold !== Number(transfer.received_qty ?? 0)) {
      toast.error(`Accepted + rejected + hold must equal the received quantity (${transfer.received_qty ?? 0})`);
      return;
    }
    if (!transfer.product_id) { toast.error("Transfer has no product mapped"); return; }
    setActing(transfer.id);
    try {
      const balanceDb = supabase as unknown as { from: (relation: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
      let balanceQuery = balanceDb
        .from("inventory_stock_balances")
        .select("version")
        .eq("product_id", transfer.product_id)
        .eq("location_code", "FINISHED_GOODS");
      // One product can hold a balance under more than one SKU; Core checks the version of the transfer's own SKU.
      if (transfer.sku) balanceQuery = balanceQuery.eq("sku", transfer.sku);
      const { data: balance, error: balanceError } = await balanceQuery.maybeSingle();
      if (balanceError) { toast.error("Could not read the current stock. Try again."); return; }
      const error = await callGovernedRpc("accept_rgs_production_receipt", {
        p_transfer_id: transfer.id,
        p_accepted_qty: accepted,
        p_rejected_qty: rejected,
        p_hold_qty: hold,
        p_expected_balance_version: balance?.version ?? 0,
        p_correlation_id: crypto.randomUUID(),
      });
      if (error) toast.error(error.message || "Could not accept receipt");
      else {
        // Goods made for one order line are held for that line straight away, not left for whoever asks first.
        const reservationId = jobs.find((job) => job.id === transfer.job_id)?.reservation_id;
        const covered = accepted > 0 && reservationId ? await coverReservationFromStock(reservationId) : null;
        const heldForOrder = Number(covered?.reservation?.reserved_qty ?? 0) > 0;
        toast.success(heldForOrder ? `Accepted ${accepted} and held for the order` : `Accepted ${accepted} into RGS stock`);
        void load();
      }
    } finally {
      setActing(null);
    }
  }, [acceptQtyById, jobs, load]);

  const handlePickReservation = useCallback(async (reservation: Reservation) => {
    const qty = Number(pickQtyById[reservation.id]);
    if (!qty || qty <= 0) { toast.error("Enter a valid pick quantity"); return; }
    setActing(reservation.id);
    const error = await callGovernedRpc("pick_rgs_reservation", {
      p_reservation_id: reservation.id,
      p_pick_qty: qty,
      p_correlation_id: crypto.randomUUID(),
    });
    if (error) toast.error(error.message || "Could not record pick");
    else { toast.success(`Picked ${qty} ${reservation.sku}`); void load(); }
    setActing(null);
  }, [pickQtyById, load]);

  const handleIssueStock = useCallback(async (reservation: Reservation) => {
    const entry = issueById[reservation.id];
    const qty = Number(entry?.qty ?? 0);
    const destinationType = entry?.destinationType ?? "b2b";
    if (!qty || qty <= 0) { toast.error("Enter a valid issue quantity"); return; }
    setActing(reservation.id);
    const error = await callGovernedRpc("issue_rgs_stock", {
      p_reservation_id: reservation.id,
      p_issue_qty: qty,
      p_destination_type: destinationType,
      p_destination_reference: entry?.destinationRef || null,
      p_correlation_id: crypto.randomUUID(),
    });
    if (error) toast.error(error.message || "Could not issue stock");
    else { toast.success(`Issued ${qty} ${reservation.sku} to ${destinationType}`); void load(); }
    setActing(null);
  }, [issueById, load]);

  // release_rgs_reservation had zero callers anywhere in Central before
  // this -- reserve_rgs_stock and pick_rgs_reservation were wired, but a
  // reservation that's no longer needed (order cancelled, demand reduced)
  // had no governed path back to available stock.
  //
  // release_rgs_reservation's ONLY idempotency guard is a correlation_id
  // lookup against inventory_movements -- there is no state-based replay
  // protection for a PARTIAL release (unlike a full release, which flips
  // reservation_status to 'released' and so fails the "releasable state"
  // check on retry). A fresh crypto.randomUUID() per call -- this file's
  // convention for every OTHER action here -- would let a lost-response
  // retry of a partial release double-execute: reserved_qty decremented
  // twice, available_qty credited twice, for stock that was only actually
  // released once. Persist one correlation id per (reservation, qty,
  // reason) so a genuine retry of the same request reuses it and hits the
  // RPC's own idempotent early-return; changing the qty or reason before
  // retrying is a materially different request and legitimately gets a
  // fresh one.
  const releaseCorrelationRef = useRef<Record<string, { qty: string; reason: string; correlationId: string }>>({});
  const handleReleaseReservation = useCallback(async (reservation: Reservation) => {
    const entry = releaseById[reservation.id];
    const qty = Number(entry?.qty ?? 0);
    const reason = entry?.reason?.trim();
    if (!qty || qty <= 0) { toast.error("Enter a valid release quantity"); return; }
    if (!reason) { toast.error("A reason is required to release a reservation"); return; }

    const qtyKey = entry?.qty ?? "";
    const cached = releaseCorrelationRef.current[reservation.id];
    const correlationId = cached && cached.qty === qtyKey && cached.reason === reason
      ? cached.correlationId
      : crypto.randomUUID();
    releaseCorrelationRef.current[reservation.id] = { qty: qtyKey, reason, correlationId };

    setActing(reservation.id);
    const error = await callGovernedRpc("release_rgs_reservation", {
      p_reservation_id: reservation.id,
      p_release_qty: qty,
      p_reason_code: reason,
      p_correlation_id: correlationId,
    });
    if (error) toast.error(error.message || "Could not release the reservation");
    else {
      toast.success(`Released ${qty} ${reservation.sku} back to available stock`);
      delete releaseCorrelationRef.current[reservation.id];
      setReleaseById((prev) => { const next = { ...prev }; delete next[reservation.id]; return next; });
      void load();
    }
    setActing(null);
  }, [releaseById, load]);

  const handleAcknowledgeIssue = useCallback(async (issue: IssueEvent) => {
    const qty = Number(ackQtyById[issue.id] ?? issue.issued_qty);
    if (!qty || qty < 0) { toast.error("Enter a valid acknowledged quantity"); return; }
    setActing(issue.id);
    const error = await callGovernedRpc("acknowledge_rgs_issue", {
      p_issue_id: issue.id,
      p_acknowledged_qty: qty,
      p_correlation_id: crypto.randomUUID(),
    });
    if (error) toast.error(error.message || "Could not acknowledge handover");
    else { toast.success(`Handover acknowledged for ${issue.sku}`); void load(); }
    setActing(null);
  }, [ackQtyById, load]);

  const states = useMemo(() => {
    const availableByProduct = availability.reduce((totals, row) => {
      totals.set(row.product_id, (totals.get(row.product_id) ?? 0) + Number(row.available_for_b2b_qty));
      return totals;
    }, new Map<string, number>());
    const remainingByProduct = new Map(availableByProduct);
    return demand.map((row): DemandState => {
      const requestedQty = Math.max(Number(row.quantity) - Number(row.actual_packed_qty ?? 0), 0);
      const remaining = row.product_id ? remainingByProduct.get(row.product_id) ?? 0 : 0;
      const conversion = conversions[row.id] ?? null;
      const packQty = conversion?.conversion_status === "CONFIRMED" ? conversion.primary_pack_count : 0;
      const attribution = resolveFactoryLineReservations(row, reservations);
      const rowReservations = attribution.matched;
      // Packs already held for this line are ready for it, although they no longer count as free stock.
      const held = Math.max(rowReservations.reduce((total, reservation) =>
        total + Number(reservation.reserved_qty) + Number(reservation.fulfilled_qty), 0) - Number(row.actual_packed_qty ?? 0), 0);
      const heldForLine = Math.min(held, packQty);
      const allocated = Math.min(Math.floor(remaining), packQty - heldForLine);
      const readyQty = heldForLine + allocated;
      if (row.product_id) remainingByProduct.set(row.product_id, Math.max(remaining - allocated, 0));
      const lineReservationIds = new Set(rowReservations.map((reservation) => reservation.id));
      const rowJobs = jobs.filter((job) => isFactoryJobForLine(job, row.id, lineReservationIds));
      return {
        ...row,
        sku: row.product?.sku ?? "SKU not assigned",
        requestedQty,
        conversion,
        availableQty: readyQty,
        unheldQty: Math.max(packQty - heldForLine, 0),
        shortageQty: Math.max(packQty - readyQty, 0),
        jobs: rowJobs,
        reservations: rowReservations,
        ambiguousLegacyLineage: attribution.ambiguousLegacy,
      };
    });
  }, [availability, demand, jobs, reservations, conversions]);

  // The latest accepted batch made for each order line travels with it to Dispatch.
  const batchByOrderItem = useMemo(() => {
    const lineByReservation = new Map(reservations.map((reservation) =>
      [reservation.id, reservation.demand_reference?.replace(/^order_item:/, "") ?? ""]));
    const batches = new Map<string, string | null>();
    for (const transfer of transfers) {
      if (!Number(transfer.accepted_qty)) continue;
      const job = jobs.find((candidate) => candidate.id === transfer.job_id);
      const lineId = job?.order_item_id ?? (job?.reservation_id ? lineByReservation.get(job.reservation_id) : undefined);
      if (lineId) batches.set(lineId, transfer.batch_number);
    }
    return Object.fromEntries(batches);
  }, [reservations, transfers, jobs]);

  const matchesFilter = (row: DemandState, queue: QueueFilter) => {
    if (queue === "shortages") return row.shortageQty > 0 || (row.requestedQty > 0 && row.conversion?.conversion_status !== "CONFIRMED");
    if (queue === "production") return row.jobs.some((job) => openJobStatuses.has(job.status));
    if (queue === "receipts") return row.jobs.some((job) => transfers.some((transfer) => transfer.job_id === job.id));
    return true;
  };
  const filtered = states.filter((row) => matchesFilter(row, filter));
  const selected = states.find((row) => row.id === selectedId) ?? null;
  const selectedTransfers = selected
    ? transfers.filter((transfer) => selected.jobs.some((job) => job.id === transfer.job_id))
    : [];
  const selectedIssueEvents = selected
    ? issueEvents.filter((issue) => selected.reservations.some((reservation) => reservation.id === issue.reservation_id))
    : [];
  const shortageCount = states.filter((row) => row.shortageQty > 0).length;
  // Custody/allocation stay disabled until every page of every read model loaded.
  const custodyLocked = loading || error != null;
  // Legacy (un-anchored) reservations stay reachable while they hold stock OR
  // while any of their issued stock still awaits handover acknowledgement, even
  // after the reservation itself became terminal or zero-qty.
  const pendingIssueReservationIds = new Set(issueEvents.filter((issue) => issue.status === "issued").map((issue) => issue.reservation_id));
  const legacyCustody = reservations.filter((reservation) =>
    isUnresolvedLegacyReservation(reservation) || (isLegacyReservation(reservation) && pendingIssueReservationIds.has(reservation.id)));
  // Production jobs with no order_item_id that point at an un-anchored legacy
  // reservation can never match a demand line (exact-line path is unchanged).
  // Keep their receipts reachable here instead of attaching them to a same-SKU line.
  const legacyReservationIds = new Set(reservations.filter(isLegacyReservation).map((reservation) => reservation.id));
  const legacyJobs = jobs.filter((job) => !job.order_item_id && !!job.reservation_id && legacyReservationIds.has(job.reservation_id));
  const legacyTransfers = transfers.filter((transfer) => legacyJobs.some((job) => job.id === transfer.job_id));
  const legacyJobsShown = legacyJobs.filter((job) =>
    openJobStatuses.has(job.status) || legacyTransfers.some((transfer) => transfer.job_id === job.id));
  const legacyIssueEvents = issueEvents.filter((issue) => legacyCustody.some((reservation) => reservation.id === issue.reservation_id));

  const renderTransfer = (transfer: Transfer) => (
        <div key={transfer.id} className="rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs">{shortRef(transfer.id)}</span>
              <Badge variant="outline" className="text-[10px] uppercase">{transfer.status ?? "in_transit"}</Badge>
              <span className="text-xs text-muted-foreground">
                declared {formatQty(transfer.declared_qty ?? transfer.quantity)} · dispatched {formatQty(transfer.quantity)}
                {transfer.received_qty != null && ` · received ${formatQty(transfer.received_qty)}`}
                {transfer.accepted_qty != null && ` · accepted ${formatQty(transfer.accepted_qty)}`}
              </span>
            </div>
          </div>
          {transfer.status === "in_transit" && (
            <div className="mt-2 flex items-end gap-2">
              <label className="text-xs font-medium text-[#6B6358]">Received<Input type="number" step="0.001" min="0" inputMode="decimal" placeholder="Received qty" className="mt-1 h-10 w-32 text-sm"
                value={receiptQtyById[transfer.id] ?? ""}
                onChange={(e) => { setReceiptQtyById((prev) => ({ ...prev, [transfer.id]: e.target.value })); }} /></label>
              <Button size="sm" variant="outline" disabled={custodyLocked || acting === transfer.id} onClick={() => void handleRecordReceipt(transfer)}>
                {acting === transfer.id ? "Working…" : "Record receipt"}
              </Button>
            </div>
          )}
          {transfer.status === "received" && (
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <label className="text-xs font-medium text-[#6B6358]">Accepted<Input type="number" step="0.001" min="0" inputMode="decimal" placeholder="Accepted" className="mt-1 h-10 w-24 text-sm"
                value={acceptQtyById[transfer.id]?.accepted ?? ""}
                onChange={(e) => { setAcceptQtyById((prev) => ({ ...prev, [transfer.id]: { accepted: e.target.value, rejected: prev[transfer.id]?.rejected ?? "0", hold: prev[transfer.id]?.hold ?? "0" } })); }} /></label>
              <label className="text-xs font-medium text-[#6B6358]">Rejected<Input type="number" step="0.001" min="0" inputMode="decimal" placeholder="Rejected" className="mt-1 h-10 w-24 text-sm"
                value={acceptQtyById[transfer.id]?.rejected ?? ""}
                onChange={(e) => { setAcceptQtyById((prev) => ({ ...prev, [transfer.id]: { accepted: prev[transfer.id]?.accepted ?? "0", rejected: e.target.value, hold: prev[transfer.id]?.hold ?? "0" } })); }} /></label>
              <label className="text-xs font-medium text-[#6B6358]">On hold<Input type="number" step="0.001" min="0" inputMode="decimal" placeholder="Hold" className="mt-1 h-10 w-24 text-sm"
                value={acceptQtyById[transfer.id]?.hold ?? ""}
                onChange={(e) => { setAcceptQtyById((prev) => ({ ...prev, [transfer.id]: { accepted: prev[transfer.id]?.accepted ?? "0", rejected: prev[transfer.id]?.rejected ?? "0", hold: e.target.value } })); }} /></label>
              <Button size="sm" disabled={custodyLocked || acting === transfer.id} onClick={() => void handleAcceptReceipt(transfer)}>
                {acting === transfer.id ? "Working…" : "Accept into RGS stock"}
              </Button>
            </div>
          )}
        </div>
  );

  const renderReservation = (reservation: Reservation) => (
        <div key={reservation.id} className="rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs">{shortRef(reservation.id)}</span>
              <Badge variant="outline" className="text-[10px] uppercase">{reservation.reservation_status.replace(/_/g, " ")}</Badge>
              <span className="text-xs text-muted-foreground">
                reserved {formatQty(reservation.reserved_qty)} · fulfilled {formatQty(reservation.fulfilled_qty)} of {formatQty(reservation.requested_qty)}
              </span>
            </div>
          </div>
          {reservation.reserved_qty > 0 && !isTerminalReservation(reservation) && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Input type="number" step="0.001" placeholder="Pick qty" className="h-8 w-28 text-xs"
                value={pickQtyById[reservation.id] ?? ""}
                onChange={(e) => { setPickQtyById((prev) => ({ ...prev, [reservation.id]: e.target.value })); }} />
              <Button size="sm" variant="outline" disabled={custodyLocked || acting === reservation.id} onClick={() => void handlePickReservation(reservation)}>
                {acting === reservation.id ? "Working…" : "Record pick"}
              </Button>
              <Input type="number" step="0.001" placeholder="Issue qty" className="h-8 w-28 text-xs"
                value={issueById[reservation.id]?.qty ?? ""}
                onChange={(e) => { setIssueById((prev) => ({ ...prev, [reservation.id]: { qty: e.target.value, destinationType: prev[reservation.id]?.destinationType ?? "b2b", destinationRef: prev[reservation.id]?.destinationRef ?? "" } })); }} />
              <Select value={issueById[reservation.id]?.destinationType ?? "b2b"}
                onValueChange={(value) => { setIssueById((prev) => ({ ...prev, [reservation.id]: { qty: prev[reservation.id]?.qty ?? "", destinationType: value, destinationRef: prev[reservation.id]?.destinationRef ?? "" } })); }}>
                <SelectTrigger className="h-8 w-28 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{destinationTypes.map((type) => <SelectItem key={type} value={type} className="uppercase">{type}</SelectItem>)}</SelectContent>
              </Select>
              <Input placeholder="Destination ref" className="h-8 w-32 text-xs"
                value={issueById[reservation.id]?.destinationRef ?? ""}
                onChange={(e) => { setIssueById((prev) => ({ ...prev, [reservation.id]: { qty: prev[reservation.id]?.qty ?? "", destinationType: prev[reservation.id]?.destinationType ?? "b2b", destinationRef: e.target.value } })); }} />
              <Button size="sm" disabled={custodyLocked || acting === reservation.id} onClick={() => void handleIssueStock(reservation)}>
                {acting === reservation.id ? "Working…" : "Issue stock"}
              </Button>
              <Input type="number" step="0.001" placeholder="Release qty" className="h-8 w-28 text-xs"
                value={releaseById[reservation.id]?.qty ?? ""}
                onChange={(e) => { setReleaseById((prev) => ({ ...prev, [reservation.id]: { qty: e.target.value, reason: prev[reservation.id]?.reason ?? "" } })); }} />
              <Input placeholder="Reason (e.g. order_cancelled)" className="h-8 w-44 text-xs"
                value={releaseById[reservation.id]?.reason ?? ""}
                onChange={(e) => { setReleaseById((prev) => ({ ...prev, [reservation.id]: { qty: prev[reservation.id]?.qty ?? "", reason: e.target.value } })); }} />
              <Button size="sm" variant="destructive" disabled={custodyLocked || acting === reservation.id} onClick={() => void handleReleaseReservation(reservation)}>
                {acting === reservation.id ? "Working…" : "Release"}
              </Button>
            </div>
          )}
        </div>
  );

  const renderIssue = (issue: IssueEvent) => (
        <div key={issue.id} className="rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs">{shortRef(issue.id)}</span>
              <Badge variant={issue.status === "variance" ? "destructive" : "outline"} className="text-[10px] uppercase">{issue.status}</Badge>
              <span className="text-xs text-muted-foreground">
                issued {formatQty(issue.issued_qty)} to {issue.destination_type}
                {issue.destination_reference && ` (${issue.destination_reference})`}
                {issue.acknowledged_qty != null && ` · acknowledged ${formatQty(issue.acknowledged_qty)}`}
              </span>
            </div>
          </div>
          {issue.status === "issued" && (
            <div className="mt-2 flex items-center gap-2">
              <Input type="number" step="0.001" placeholder={`Ack qty (${issue.issued_qty})`} className="h-8 w-32 text-xs"
                value={ackQtyById[issue.id] ?? ""}
                onChange={(e) => { setAckQtyById((prev) => ({ ...prev, [issue.id]: e.target.value })); }} />
              <Button size="sm" disabled={custodyLocked || acting === issue.id} onClick={() => void handleAcknowledgeIssue(issue)}>
                {acting === issue.id ? "Working…" : "Acknowledge handover"}
              </Button>
            </div>
          )}
        </div>
  );

  const scanned = scanCode.trim() ? transfersForBatch(transfers, scanCode) : [];
  const sum = (values: (number | null)[]) => values.reduce<number>((total, value) => total + Number(value ?? 0), 0);
  const pendingReceipts = transfers.filter((row) => row.status === "in_transit" || row.status === "received");
  const receiptVariances = pendingReceipts.filter((row) => row.received_qty != null && Number(row.received_qty) !== Number(row.quantity)).length;
  const toPick = reservations.filter((row) => row.reserved_qty > 0 && !isTerminalReservation(row)).length;
  const waitingAck = issueEvents.filter((row) => row.status === "issued").length;
  const demandState = (row: DemandState): [string, PillTone] =>
    row.requestedQty <= 0 ? ["Completed", "plain"] : !row.product_id ? ["Product missing", "bad"] : row.conversion?.conversion_status !== "CONFIRMED" ? ["Conversion pending", "warn"]
      : row.shortageQty <= 0 ? ["Ready", "good"] : row.jobs.some((job) => openJobStatuses.has(job.status)) ? ["In prod", "warn"] : ["Shortage", "bad"];

  return (
    <div className="appverse-shell mx-auto max-w-[1440px] space-y-5 p-4 pb-24 font-ui text-[#1C1915]" data-testid="macro-ready-goods-surface">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold sm:text-[28px]" style={{ fontFamily: "inherit" }}>RGS Command Centre</h1>
          <p className="text-sm text-[#6B6358]">Demand, production, receipt, pick, issue, handover</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />Refresh
        </Button>
      </header>
      <nav aria-label="Ready Goods screens" className="flex gap-2 overflow-x-auto rounded-xl bg-[#1B1915] p-1.5 text-sm font-semibold text-[#CFC8BB]">
        <span aria-current="page" className="shrink-0 rounded-lg bg-[#353024] px-4 py-2.5 text-white">Command</span>
        {SCREENS.map(([label, to]) => <a key={to} href={to} className="shrink-0 rounded-lg px-4 py-2.5 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">{label}</a>)}
      </nav>

      {error && <Card className="border-destructive/40"><CardContent className="flex items-center gap-2 p-4 text-sm text-destructive"><AlertTriangle className="h-4 w-4" />RGS contracts could not be read: {error}</CardContent></Card>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Open demand" value={error ? "—" : states.filter((row) => row.requestedQty > 0).length} note={error ? "Not read" : `${shortageCount} shortage`} tone={error ? "warn" : shortageCount ? "bad" : "good"} />
        <Metric label="Ready stock" value={error ? "—" : sum(availability.map((row) => row.available_for_b2b_qty))} note={error ? "Not read" : `${availability.filter((row) => row.available_for_b2b_qty > 0).length} SKUs`} tone={error ? "warn" : "good"} />
        <Metric label="Pending receipt" value={error ? "—" : pendingReceipts.length} note={error ? "Not read" : `${receiptVariances} variance`} tone={error || receiptVariances ? "warn" : "good"} />
        <Metric label="Pick / issue" value={error ? "—" : toPick} note={error ? "Not read" : `${waitingAck} waiting ack`} tone={error || waitingAck ? "warn" : "good"} />
      </div>

      <section aria-label="Scan a tray tag" className={PANEL}>
        <label className="text-sm font-semibold">Scan a tray tag
          <Input className="mt-1 h-11 max-w-sm text-base" placeholder="Batch code" autoComplete="off" value={scanCode} onChange={(e) => { setScanCode(e.target.value); }} />
        </label>
        {scanCode.trim() !== "" && (
          <div className="mt-2 space-y-2">
            {scanned.map((transfer) => renderTransfer(transfer))}
            {!scanned.length && <p role="status" className="text-sm text-[#7A4B00]">Nothing with this batch is waiting to be received or accepted.</p>}
          </div>
        )}
      </section>

      <HandToDispatchPanel className={PANEL} batchByOrderItem={batchByOrderItem} onHandedOver={() => { void load(); }} />

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section className={PANEL}>
          <p className={EYEBROW}>Demand control</p>
          <h2 className="text-lg font-semibold" style={{ fontFamily: "inherit" }}>Orders and internal demand</h2>
          <div className="my-3 flex flex-wrap gap-2">{QUEUE_FILTERS.map(([value, tone]) => (
            <button key={value} type="button" aria-label={value} aria-pressed={filter === value} onClick={() => { setFilter(value); }}
              className={`min-h-10 rounded-full px-4 text-sm font-semibold capitalize ${PILL_CLASS.get(tone) ?? ""} ${filter === value ? "ring-2 ring-[#1C1915]" : ""}`}>{value} {states.filter((row) => matchesFilter(row, value)).length}</button>
          ))}</div>
          <div className={`${QUEUE_GRID} hidden border-b border-[#E3DCCB] pb-2 text-[11px] font-medium text-[#6B6358] sm:grid`}><span>ORDER</span><span>SKU / PRODUCT</span><span>REQ</span><span>READY</span><span>SHORT</span><span>STATE</span></div>
          {filtered.map((row) => {
            const [label, tone] = demandState(row);
            const packs = row.conversion?.conversion_status === "CONFIRMED" ? formatQty(row.conversion.primary_pack_count) : "?";
            return (
              <button key={row.id} type="button" onClick={() => { setSelectedId(row.id); }} aria-pressed={selectedId === row.id}
                className={`${QUEUE_GRID} grid w-full items-center border-b border-[#E3DCCB] py-3.5 text-left text-sm ${selectedId === row.id ? "bg-[#FFF4E6]" : "hover:bg-[#FBF6EA]"}`}>
                <span className="order-3 col-span-3 min-w-0 sm:order-none sm:col-span-1"><b className="block text-xs font-semibold">{orderRef(row.order, row.order_id)}</b><span className="block truncate text-xs text-[#6B6358]">{row.order?.company?.business_name ?? "Customer"}</span></span>
                <span className="col-span-2 min-w-0 sm:col-span-1"><b className="block truncate font-semibold">{row.sku}</b><span className="block truncate text-xs text-[#6B6358]">{row.product?.name ?? row.sku}</span>
                  <span className="block truncate text-xs text-[#6B6358]">{row.requestedQty <= 0 ? "No remaining demand" : `${row.jobs.length} linked production job${row.jobs.length === 1 ? "" : "s"}`}</span></span>
                <b className="order-4 font-semibold tabular-nums sm:order-none"><Small>Req</Small>{packs}</b><b className="order-5 font-semibold tabular-nums text-[#1F7A4A] sm:order-none"><Small>Ready</Small>{formatQty(row.availableQty)}</b>
                <b className={`order-6 font-semibold tabular-nums sm:order-none ${row.shortageQty > 0 ? "text-[#B3261E]" : ""}`}><Small>Short</Small>{packs === "?" ? "?" : formatQty(row.shortageQty)}</b>
                <span className="text-right sm:text-left"><Pill tone={tone}>{label}</Pill></span>
              </button>
            );
          })}
          {!loading && !filtered.length && <Empty text={error ? "Demand could not be read. Refresh to try again." : "No RGS demand matches this queue."} />}
          <p className="mt-4 text-xs text-[#6B6358]">Quantities are packs. Only the quantity Ready Goods accepts is added to stock.</p>
        </section>

        <section className={PANEL}>
          <p className={EYEBROW}>Selected demand</p>
            {selected ? <div className="space-y-6">
              <div>
                <h2 className="text-lg font-semibold" style={{ fontFamily: "inherit" }}>{selected.product?.name ?? "No product mapped"}</h2>
                <div className="mb-2 mt-2 flex flex-wrap gap-2"><Pill tone="plain">{orderRef(selected.order, selected.order_id)}</Pill>{selected.shortageQty > 0 && <Pill tone="bad">{`${formatQty(selected.shortageQty)} packs short`}</Pill>}</div>
                <Detail label="SKU" value={selected.sku} />
                <Detail label="Commercial Order" value={selected.conversion?.commercial_quantity != null ? `${formatQty(selected.conversion.commercial_quantity)} ${selected.conversion.commercial_uom ?? ""}` : formatQty(selected.requestedQty)} />
                <Detail label="RGS Packs (Rounded Up)" value={selected.conversion?.primary_pack_count != null ? formatQty(selected.conversion.primary_pack_count) : "Unavailable"} />
                <Detail label="Production Requirement (kg)" value={selected.conversion?.manufacturing_quantity_kg != null ? formatQty(selected.conversion.manufacturing_quantity_kg) : "Unavailable"} />
                <Detail label="Rounding Variance" value={selected.conversion?.rounding_variance_kg != null ? `${formatQty(selected.conversion.rounding_variance_kg)} kg` : "Unavailable"} />
                {selectedTransfers.length > 0 && <Detail label="Sent to RGS / accepted" value={`${formatQty(sum(selectedTransfers.map((t) => t.quantity)))} / ${formatQty(sum(selectedTransfers.map((t) => t.accepted_qty)))}`} />}
              </div>

              {selected.requestedQty > 0 && selected.conversion?.conversion_status !== "CONFIRMED" && (
                <p role="alert" className="text-sm text-amber-700">
                  {!selected.product_id
                    ? "This order line has no product mapping. Map the product in the order source before allocation."
                    : selected.conversion?.conversion_status === "MISSING_PACK_WEIGHT"
                    ? "Primary pack weight (kg) is missing. Configure kg_per_primary_pack in Product Master before allocation."
                    : selected.conversion?.conversion_status === "INCOMPLETE_COMMERCIAL_UOM"
                      ? "Commercial UOM cannot be converted. Correct the SKU unit specifications before allocation."
                      : "Core conversion is unavailable. Refresh or check the SKU specifications before allocation."}
                </p>
              )}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">Shortage routing and production correlation</h2>
                  {selected.requestedQty > 0 && (selected.shortageQty > 0 || selected.unheldQty > 0 || selected.conversion?.conversion_status !== "CONFIRMED") && (
                    <Button size="sm" disabled={custodyLocked || acting === selected.id || selected.ambiguousLegacyLineage || selected.conversion?.conversion_status !== "CONFIRMED"} onClick={() => void handleAllocateAndRouteShortage(selected)}>
                      {acting === selected.id ? "Working…" : selected.shortageQty > 0 || selected.unheldQty === 0 ? "Allocate & route shortage" : "Hold for this order"}
                    </Button>
                  )}
                </div>
                <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Job</TableHead><TableHead>Department</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Assigned</TableHead><TableHead className="text-right">Produced</TableHead><TableHead>Batch</TableHead></TableRow></TableHeader><TableBody>{selected.jobs.map((job) => <TableRow key={job.id}><TableCell className="font-mono text-xs">{shortRef(job.id)}</TableCell><TableCell>{job.department}</TableCell><TableCell><StatusBadge status={job.status} /></TableCell><TableCell className="text-right">{formatQty(job.assigned_qty)}</TableCell><TableCell className="text-right">{formatQty(job.produced_qty ?? 0)}</TableCell><TableCell>{job.batch_number ?? "Pending"}</TableCell></TableRow>)}</TableBody></Table></div>
                {selected.shortageQty > 0 && selected.ambiguousLegacyLineage && (
                  <p role="alert" className="text-xs text-amber-700" data-testid="rgs-allocation-blocked-reason">
                    Allocation is blocked: an open legacy RGS reservation for this order and SKU has no source-line reference. Resolve it in the
                    Legacy custody reconciliation section below; it is not assigned to any order line.
                  </p>
                )}
                {!selected.jobs.length && <Empty text={selected.shortageQty > 0 ? "Shortage identified; use “Allocate & route shortage” to reserve available stock and send the exact remainder to Production." : "No production job is required for this demand."} />}
              </section>

              <section className="space-y-3">
                <h2 className="text-sm font-semibold">Production-to-RGS receipt evidence</h2>
                <div className="space-y-2">
                  {selectedTransfers.map((transfer) => renderTransfer(transfer))}
                </div>
                {!selectedTransfers.length && <Empty text="No Production-to-RGS transfer evidence is linked to this demand." />}
              </section>

              <section className="space-y-3">
                <h2 className="text-sm font-semibold">Picking &amp; issue</h2>
                <div className="space-y-2">
                  {selected.reservations.map((reservation) => renderReservation(reservation))}
                </div>
                {!selected.reservations.length && <Empty text="No RGS stock reservation exists yet for this demand." />}
              </section>

              <section className="space-y-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold"><Truck className="h-4 w-4 text-primary" />Handover acknowledgement</h2>
                <div className="space-y-2">
                  {selectedIssueEvents.map((issue) => renderIssue(issue))}
                </div>
                {!selectedIssueEvents.length && <Empty text="No stock has been issued out of RGS for this demand yet." />}
              </section>
            </div> : <Empty text="Select an RGS demand line to inspect its availability and production evidence." />}
        </section>
      </div>

      {(legacyCustody.length > 0 || legacyJobsShown.length > 0) && (
        <Card className="border-amber-300 bg-amber-50/40" data-testid="rgs-legacy-custody-queue">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base"><AlertTriangle className="h-4 w-4 text-amber-700" />Legacy custody reconciliation ({legacyCustody.length + legacyJobsShown.length})</CardTitle>
            <p className="text-xs text-muted-foreground">
              Open reservations, and production jobs linked to them, without an <code>order_item:</code> source-line reference. They are never
              auto-assigned to a sales-order line and no replacement reservation is created. Resolve each one with the governed pick / issue /
              release / acknowledge / receipt controls below.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            {legacyCustody.map((reservation) => (
              <div key={reservation.id} className="space-y-2 rounded-lg border bg-background p-2">
                <p className="text-[11px] text-muted-foreground">
                  Reservation {shortRef(reservation.id)} · {reservation.sku} · order {reservation.order_id ? `SO#${shortRef(reservation.order_id)}` : "not recorded"} · reference {reservation.demand_reference ?? "missing"}
                </p>
                {renderReservation(reservation)}
                {legacyIssueEvents.filter((issue) => issue.reservation_id === reservation.id).map((issue) => renderIssue(issue))}
              </div>
            ))}
            {legacyJobsShown.map((job) => (
              <div key={job.id} className="space-y-2 rounded-lg border bg-background p-2" data-testid="rgs-legacy-job">
                <div className="text-[11px] text-muted-foreground">
                  Production job {shortRef(job.id)} · {job.department} · <StatusBadge status={job.status} /> · assigned {formatQty(job.assigned_qty)} · produced {formatQty(job.produced_qty ?? 0)} · legacy reservation {job.reservation_id ? shortRef(job.reservation_id) : "missing"}
                </div>
                {legacyTransfers.filter((transfer) => transfer.job_id === job.id).map((transfer) => renderTransfer(transfer))}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function orderRef(order: { order_number?: string | null } | null | undefined, orderId: string) { return order?.order_number || `SO#${shortRef(orderId)}`; }
function shortRef(value: string) { return value.slice(0, 8).toUpperCase(); }
function formatQty(value: number) { return Number(value).toLocaleString("en-IN", { maximumFractionDigits: 3 }); }
function StatusBadge({ status }: { status: string }) { return <Badge variant={status === "rejected" ? "destructive" : "outline"} className="text-[10px] uppercase">{status.replace(/_/g, " ")}</Badge>; }
function Detail({ label, value }: { label: string; value: string }) { return <div className="flex items-baseline justify-between gap-4 border-b border-[#E3DCCB] py-3 text-sm"><span className="text-[#6B6358]">{label}</span><b className="text-right font-semibold">{value}</b></div>; }
function Small({ children }: { children: string }) { return <span className="mr-1 text-xs font-medium text-[#6B6358] sm:hidden">{children}</span>; }
function Pill({ tone, children }: { tone: PillTone; children: string }) { return <span className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${PILL_CLASS.get(tone) ?? ""}`}>{children}</span>; }
function Metric({ label, value, note, tone }: { label: string; value: number | string; note: string; tone: PillTone }) { return <div className={`${PANEL} !p-4`}><p className="text-xs font-medium uppercase text-[#6B6358]">{label}</p><div className="mt-1 flex flex-wrap items-end justify-between gap-2"><b className="text-3xl font-bold tabular-nums">{typeof value === "number" ? formatQty(value) : value}</b><Pill tone={tone}>{note}</Pill></div></div>; }
function Empty({ text }: { text: string }) { return <p className="py-8 text-center text-sm text-muted-foreground">{text}</p>; }