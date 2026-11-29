import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseBarcodeExecutionBundle } from "@/lib/barcode-execution";
import type { OperationalScanRecord } from "@/lib/barcode-execution/barcodeExecutionTypes";
import {
  canExecuteOnBoard,
  filterBoardEvents,
  getDepartmentBoard,
  projectExecutionBoardLanes,
  type DepartmentBoardId,
  type ExecutionBoardLanes,
} from "@/lib/execution-boards";
import {
  buildOperationalPhotoMetadata,
  formatPhotoNoteLine,
  photoMetadataForEvent,
} from "@/lib/operational-media";
import {
  createSupabaseOperationalExecutionBundle,
  OperationalExecutionError,
  type OperationalExecutionContext,
  type OperationalExecutionService,
} from "@/lib/operational-execution";
import type { MappedQueueItem } from "@/lib/persistent-queues/queueRowMapper";
import type { OperationalStoreEventRecord } from "@/lib/operational-events/operationalEventTypes";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { mapScanRow, type ScanRow } from "@/lib/barcode-execution/barcodeExecutionTypes";
import type { InventoryReservationRecord } from "@/lib/inventory-reservations/reservationTypes";
import {
  EXECUTION_POLL_INTERVAL_MS,
  EXECUTION_STALE_THRESHOLD_MS,
  EXECUTION_UX_LABELS,
} from "@/lib/execution-ux/executionUxConstants";

const operationalDb = supabase as unknown as SupabaseClient;

const POLL_MS = EXECUTION_POLL_INTERVAL_MS;
/** Upper bound for one whole refresh (four reads); well inside the poll interval so a hung read cannot stall polling. */
const REFRESH_DEADLINE_MS = 20_000;

/** Thrown by the read steps when their refresh was superseded, expired or unmounted: stops further sequential reads. */
class RefreshCancelled extends Error {}

type BoardRead = {
  list: MappedQueueItem[];
  scans: OperationalScanRecord[];
  reservations: InventoryReservationRecord[];
  events: OperationalStoreEventRecord[];
};


export function useDepartmentExecutionBoard(boardId: DepartmentBoardId) {
  const config = getDepartmentBoard(boardId);
  const { user, role } = useAuth();
  const bundle = useMemo(() => createSupabaseOperationalExecutionBundle(supabase), []);
  const scanBundle = useMemo(() => createSupabaseBarcodeExecutionBundle(supabase), []);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<MappedQueueItem[]>([]);
  const [scans, setScans] = useState<OperationalScanRecord[]>([]);
  const [events, setEvents] = useState<OperationalStoreEventRecord[]>([]);
  const [reservations, setReservations] = useState<InventoryReservationRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pinnedVersion, setPinnedVersion] = useState<number | null>(null);
  const [lastLoadedAt, setLastLoadedAt] = useState<string | null>(null);
  const [versionConflict, setVersionConflict] = useState(false);
  const [lastScanResult, setLastScanResult] = useState<{
    correlationId: string;
    eventId?: string;
    verificationStatus?: string;
    mismatchReason?: string | null;
  } | null>(null);

  const canWrite = canExecuteOnBoard(role, config.queueTypes);

  const isStale =
    lastLoadedAt !== null && Date.now() - new Date(lastLoadedAt).getTime() > EXECUTION_STALE_THRESHOLD_MS;

  const setSelectedIdPinned = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      const item = id ? items.find((i) => i.id === id) : null;
      setPinnedVersion(item?.version ?? null);
      setVersionConflict(false);
    },
    [items],
  );

  const executionContext = useMemo((): OperationalExecutionContext | null => {
    if (!user?.id || !role) return null;
    return {
      correlationId: crypto.randomUUID(),
      actorUserId: user.id,
      actorRole: role,
      actorDepartment: config.ownerDepartment,
    };
  }, [user?.id, role, config.ownerDepartment]);

  const lanes: ExecutionBoardLanes = useMemo(() => {
    const nowIso = new Date().toISOString();
    return projectExecutionBoardLanes(items, config, nowIso, scans, reservations);
  }, [items, config, scans, reservations]);

  const selectedItem = items.find((i) => i.id === selectedId) ?? null;

  useEffect(() => {
    if (selectedItem && pinnedVersion !== null && selectedItem.version !== pinnedVersion) {
      setVersionConflict(true);
    }
  }, [selectedItem, pinnedVersion]);

  const drawerEvents = useMemo(() => {
    if (!selectedItem) return [];
    return filterBoardEvents(events, selectedItem.id, selectedItem.entityId);
  }, [events, selectedItem]);

  const drawerScans = useMemo(() => {
    if (!selectedItem) return [];
    return scans.filter((s) => s.entityId === selectedItem.entityId || s.queueItemId === selectedItem.id);
  }, [scans, selectedItem]);

  // Ownership of reads. Every refresh gets a number; only the newest may publish, and nothing publishes after unmount.
  // The four reads are held back and published TOGETHER, so a failure part-way can never leave the board showing new
  // queue items beside older scans/events/reservations (the previous behaviour published the first read immediately).
  const refreshSeq = useRef(0);
  const refreshing = useRef(false);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    const seq = ++refreshSeq.current;
    refreshing.current = true;
    let expired = false;
    const isCurrent = () => mounted.current && !expired && seq === refreshSeq.current;
    const stillOwner = () => {
      if (!isCurrent()) throw new RefreshCancelled(); // no further sequential read may start for a dead refresh
    };

    const readBoard = async (): Promise<BoardRead> => {
      const list = await bundle.read.listDepartmentQueueItems({
        queueTypes: config.queueTypes,
        includeCompletedToday: true,
        limit: 200,
      });
      stillOwner();

      const { data: scanData, error: scanErr } = await operationalDb
        .from("operational_scan_records")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(150);
      if (scanErr && !scanErr.message.includes("does not exist")) throw new Error(scanErr.message);
      const nextScans = ((scanData ?? []) as ScanRow[]).map(mapScanRow);
      stillOwner();

      const { data: eventData, error: eventErr } = await operationalDb
        .from("operational_events")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(250);
      if (eventErr && !eventErr.message.includes("does not exist")) throw new Error(eventErr.message);
      stillOwner();
      const { data: resData, error: resErr } = await operationalDb
        .from("inventory_reservations")
        .select("*")
        .order("updated_at", { ascending: false })
        .limit(200);
      if (resErr && !resErr.message.includes("does not exist") && !resErr.message.includes("inventory_reservations")) {
        throw new Error(resErr.message);
      }
      const nextReservations: InventoryReservationRecord[] =
        ((resData ?? []) as Record<string, unknown>[]).map((row) => ({
          id: row.id as string,
          reservationNumber: row.reservation_number as string,
          orderId: row.order_id as string,
          queueItemId: (row.queue_item_id as string) ?? null,
          customerId: (row.customer_id as string) ?? null,
          productId: row.product_id as string,
          sku: row.sku as string,
          requestedQty: Number(row.requested_qty),
          reservedQty: Number(row.reserved_qty),
          fulfilledQty: Number(row.fulfilled_qty),
          releasedQty: Number(row.released_qty),
          reservationStatus: row.reservation_status as InventoryReservationRecord["reservationStatus"],
          reservationPriority: row.reservation_priority as InventoryReservationRecord["reservationPriority"],
          sourceDepartment: (row.source_department as string) ?? null,
          reservedBy: (row.reserved_by as string) ?? null,
          approvedBy: (row.approved_by as string) ?? null,
          expiresAt: (row.expires_at as string) ?? null,
          notes: (row.notes as string) ?? null,
          correlationId: row.correlation_id as string,
          version: row.version as number,
          createdAt: row.created_at as string,
          updatedAt: row.updated_at as string,
        }));

      const nextEvents: OperationalStoreEventRecord[] =
        ((eventData ?? []) as Record<string, unknown>[]).map((row) => ({
          id: row.id as string,
          eventType: row.event_type as OperationalStoreEventRecord["eventType"],
          entityType: row.entity_type as string,
          entityId: row.entity_id as string,
          orderId: (row.order_id as string) ?? null,
          customerId: (row.customer_id as string) ?? null,
          queueItemId: (row.queue_item_id as string) ?? null,
          actorId: (row.actor_id as string) ?? null,
          actorRole: (row.actor_role as string) ?? null,
          actorDepartment: (row.actor_department as string) ?? null,
          visibility: (row.visibility as OperationalStoreEventRecord["visibility"]) ?? "internal",
          severity: (row.severity as OperationalStoreEventRecord["severity"]) ?? "info",
          title: row.title as string,
          message: (row.message as string) ?? null,
          reasonCode: (row.reason_code as string) ?? null,
          reasonText: (row.reason_text as string) ?? null,
          metadata: (row.metadata as Record<string, unknown>) ?? {},
          correlationId: row.correlation_id as string,
          idempotencyKey: (row.idempotency_key as string) ?? null,
          createdAt: row.created_at as string,
        }));

      return { list, scans: nextScans, reservations: nextReservations, events: nextEvents };
    };

    setLoading(true);
    setError(null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), REFRESH_DEADLINE_MS);
    });
    try {
      // The promise returned to callers (including runWrite/runScan, which await a refresh after a committed action)
      // settles no later than the deadline, whatever the reads do. Expired/superseded reads publish nothing and start
      // no further read; the previous consistent snapshot stays on screen.
      const outcome = await Promise.race([readBoard(), timeout]);
      if (outcome === "timeout") {
        if (isCurrent()) {
          expired = true;
          refreshing.current = false;
          setError("Board refresh timed out; showing the last update.");
          setLoading(false);
        }
        return;
      }
      if (!isCurrent()) return; // superseded by a newer refresh, or unmounted
      setItems(outcome.list);
      setScans(outcome.scans);
      setReservations(outcome.reservations);
      setEvents(outcome.events);
      setLastLoadedAt(new Date().toISOString());
    } catch (e) {
      if (e instanceof RefreshCancelled) return;
      if (isCurrent()) setError(e instanceof Error ? e.message : "Failed to load board"); // previous data stays
    } finally {
      clearTimeout(timer);
      if (isCurrent()) {
        refreshing.current = false;
        setLoading(false);
      }
    }
  }, [bundle.read, config.queueTypes]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    // The poll never starts a second read while one is running; an explicit refresh (after a write or scan) is
    // never skipped - it supersedes the running one so the operator always sees the result of their own action.
    const t = setInterval(() => {
      if (!refreshing.current) void refresh();
    }, POLL_MS);
    return () => {
      mounted.current = false;
      clearInterval(t);
    };
  }, [refresh]);

  const runWrite = useCallback(
    async <T>(
      fn: (
        exec: OperationalExecutionService,
        ctx: OperationalExecutionContext,
      ) => Promise<T>,
    ) => {
      if (!canWrite || !executionContext) {
        setError("You do not have authority to execute actions on this board");
        return null;
      }
      if (isStale || versionConflict) {
        setError(
          versionConflict ? EXECUTION_UX_LABELS.versionConflict : EXECUTION_UX_LABELS.staleData,
        );
        return null;
      }
      setError(null);
      try {
        const result = await fn(bundle.execution, {
          ...executionContext,
          correlationId: crypto.randomUUID(),
        });
        if (result && typeof result === "object" && "item" in result) {
          const written = (result as { item: { version: number } }).item;
          setPinnedVersion(written.version);
        }
        setVersionConflict(false);
        await refresh();
        return result;
      } catch (e) {
        if (e instanceof OperationalExecutionError && e.code === "stale_version") {
          setVersionConflict(true);
          setError(EXECUTION_UX_LABELS.versionConflict);
          return null;
        }
        const msg =
          e instanceof OperationalExecutionError
            ? `[${e.code}] ${e.message}`
            : e instanceof Error
              ? e.message
              : "Action failed";
        setError(msg);
        return null;
      }
    },
    [bundle.execution, canWrite, executionContext, refresh, isStale, versionConflict, items, selectedId],
  );

  const runScan = useCallback(
    async (
      kind: "carton" | "gate" | "handoff" | "intake" | "order",
      item: MappedQueueItem,
      barcodeValue: string,
      expectedBarcode: string,
      extra?: { gateId?: string; fromDepartment?: string; toDepartment?: string },
    ) => {
      if (!executionContext) return null;
      const ctx = { ...executionContext, correlationId: crypto.randomUUID() };
      try {
        const base = {
          entityType: item.entityType,
          entityId: item.entityId,
          orderId: item.orderId,
          queueItemId: item.id,
          barcodeValue,
          expectedBarcode,
        };
        let result;
        if (kind === "gate") {
          result = await scanBundle.execution.verifyDispatchGateScan(
            { ...base, gateId: extra?.gateId ?? "default-gate" },
            ctx,
          );
        } else if (kind === "handoff") {
          result = await scanBundle.execution.verifyDepartmentHandoff(
            {
              ...base,
              fromDepartment: extra?.fromDepartment ?? config.ownerDepartment,
              toDepartment: extra?.toDepartment ?? "downstream",
              expectedBarcode,
            },
            ctx,
          );
        } else if (kind === "intake") {
          result = await scanBundle.execution.verifyReadyGoodsIntake(base, ctx);
        } else if (kind === "carton") {
          result = await scanBundle.execution.verifyCartonBarcode(base, ctx);
        } else {
          result = await scanBundle.execution.verifyOrderBarcode(base, ctx);
        }
        await refresh();
        setLastScanResult({
          correlationId: ctx.correlationId,
          eventId: result.eventId,
          verificationStatus: result.verificationStatus,
          mismatchReason: result.mismatchReason,
        });
        return result;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Scan failed");
        return null;
      }
    },
    [scanBundle.execution, executionContext, config.ownerDepartment, refresh],
  );

  const attachPhoto = useCallback(
    async (item: MappedQueueItem, imageReference: string, caption?: string) => {
      if (!executionContext || !user?.id) return null;
      const meta = buildOperationalPhotoMetadata({
        imageReference,
        caption,
        queueItemId: item.id,
        department: config.ownerDepartment,
        actorUserId: user.id,
      });
      return runWrite((exec, ctx) =>
        exec.addOperationalNote(
          {
            queueItemId: item.id,
            note: formatPhotoNoteLine(meta),
            metadata: photoMetadataForEvent(meta),
          },
          ctx,
        ),
      );
    },
    [config.ownerDepartment, executionContext, runWrite, user?.id],
  );

  return {
    config,
    loading,
    error,
    lanes,
    items,
    scans,
    events,
    selectedId,
    setSelectedId: setSelectedIdPinned,
    selectedItem,
    drawerEvents,
    drawerScans,
    canWrite,
    refresh,
    runWrite,
    runScan,
    attachPhoto,
    execution: bundle.execution,
    lastLoadedAt,
    isStale,
    versionConflict,
    lastScanResult,
    actionsDisabled: isStale || versionConflict,
  };
}
