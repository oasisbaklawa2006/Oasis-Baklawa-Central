import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Lock,
  PackageCheck,
  RefreshCw,
  ScanLine,
  ShieldAlert,
} from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { dispatchDb, dispatchGovernedRpc } from "@/lib/dispatchGovernedRpc";
import {
  deleteGovernedObject,
  executeGovernedUpload,
  type GovernedStorageReference,
} from "@/lib/document-storage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import AdminPackingDispatch from "@/pages/admin/AdminPackingDispatch";
import { useAuth } from "@/hooks/useAuth";
import { normalizeRole } from "@/lib/roleNormalization";
import { ReceiveHandoffCard } from "@/components/dispatch/ReceiveHandoffCard";
import { StartShipmentCard } from "@/components/dispatch/StartShipmentCard";
import { coreErrorText } from "@/lib/coreErrorText";
import { loadOpenConsignments, receivableHandoffs, type OpenConsignment } from "@/lib/dispatch-handoff/dispatchHandoffClient";
import { evaluatePackingContracts } from "@/lib/packing-carton-dpl";

/**
 * Canonical Dispatch operator workflow (FACT-C3): the single governed path
 * from a released Sales Order through consignment creation, carton opening,
 * scanned/evidenced/locked carton truth (FACT-C1), and Dispatch Packing
 * List creation, correction and submission to Finance (FACT-C2).
 *
 * This replaces the legacy handheld packing screen -- it no longer writes
 * to `dispatch_cartons`, `order_items.actual_packed_qty`, or any
 * order-status-flipping "Finalize DPL" action. Every mutation here goes
 * through a governed oasis-supabase-core RPC against the `b2b_dispatch_*`
 * schema; there is exactly one DPL-mutation authority in the app --
 * create/supersede/submit_b2b_dispatch_packing_list_to_finance, called only
 * from this page. FACT-C3 stops at "submitted to Finance": no transporter
 * selection, loading, gate, departure or POD/delivery is implemented here.
 */

type ShipmentExecutionRow = {
  consignment_id: string;
  consignment_number: string;
  order_id: string;
  order_number: string;
  consignment_status: string;
  dispatch_mode: string;
  consignee_name: string | null;
  destination_city: string | null;
  carton_count: number;
  selected_qty: number;
  packed_qty: number;
  dispatched_qty: number;
  transporter_name: string | null;
  finance_status: "CLEARED" | "HOLD";
  open_exception_count: number;
};

type CartonRow = {
  id: string;
  carton_code: string;
  carton_sequence: number;
  status: string;
  net_weight: number | null;
  gross_weight: number | null;
  open_photo_ref: string | null;
  locked_by: string | null;
  locked_at: string | null;
  current_version: number;
};

type CartonItemRow = {
  id: string;
  carton_id: string;
  consignment_line_id: string;
  order_item_id: string;
  barcode_value: string;
  batch_lot: string;
  quantity: number;
  product_code: string;
  scanned_at: string;
};

type ScanEventRow = {
  id: string;
  barcode_value: string;
  scan_result: string;
  reason: string | null;
  created_at: string;
};

type ConsignmentLineRow = {
  id: string;
  product_code: string;
  uom: string;
  accepted_ready_qty: number;
  packed_qty: number;
};

type DplVersionRow = {
  id: string;
  version_number: number;
  status: string;
  submitted_to_finance_at: string | null;
  finance_check_state: string;
  superseded_by: string | null;
  generated_at: string;
  correlation_id: string;
};

const LOCKED_CARTON_STATUSES = new Set([
  "locked",
  "finance_check_open",
  "verified",
  "labelled",
  "ready_to_load",
  "loaded",
  "handed_over",
]);

const READY_TO_LOAD_FROM = new Set(["locked", "finance_check_open", "verified", "labelled"]);

/** Core's states in the words the floor uses. */
const STATUS_WORDS = new Map<string, string>([
  ["under_cartonisation", "Being packed"],
  ["finance_check_open", "With Finance"],
  ["submitted_to_finance", "Sent to Finance"],
  ["not_requested", "Not asked yet"],
  ["handed_over", "Left the gate"],
]);
const statusWords = (status: string): string =>
  STATUS_WORDS.get(status) ?? status.replace(/_/g, " ").replace(/^./, (first) => first.toUpperCase());

/** Dropdown of governed consignments; selecting one drives all downstream carton/DPL panels below. */
function ConsignmentSelect({
  id,
  rows,
  value,
  onValueChange,
}: {
  id: string;
  rows: ShipmentExecutionRow[];
  value: string;
  onValueChange: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger id={id}>
        <SelectValue placeholder="Choose a shipment" />
      </SelectTrigger>
      <SelectContent>
        {rows.map((row) => (
          <SelectItem key={row.consignment_id} value={row.consignment_id}>
            {row.consignment_number}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Canonical governed operator surface for the FACT-C1/FACT-C2 Dispatch RPC chain: consignment
 * and carton creation, barcode/batch scanning, weight/photo evidence, carton locking, DPL
 * generation and supersession, and Finance submission. This is the sole screen authorized to
 * mutate B2B carton, packing-list, and packed-quantity state (see `blockLegacyB2bCartonDplMutation`).
 */
/** Packing staff confirm packed orders here; cartons and shipments are the dispatch team's, and Core refuses them to packing. */
export default function DispatchManagement() {
  const role = normalizeRole(useAuth().role);
  return role === "PACKING_SUPERVISOR" ? <AdminPackingDispatch /> : <ShipmentDesk />;
}

function ShipmentDesk() {
  const [rows, setRows] = useState<ShipmentExecutionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Working consignment (the one being packed / whose DPL is being managed)
  const [workingConsignmentId, setWorkingConsignmentId] = useState("");
  const [initialOrderId] = useState(() => new URLSearchParams(window.location.search).get("order"));
  const [handoffs, setHandoffs] = useState<OpenConsignment[]>([]);
  const [cartons, setCartons] = useState<CartonRow[]>([]);
  const [consignmentLines, setConsignmentLines] = useState<ConsignmentLineRow[]>([]);
  const [dplVersions, setDplVersions] = useState<DplVersionRow[]>([]);
  const [consignmentCartonItems, setConsignmentCartonItems] = useState<CartonItemRow[]>([]);
  const [supersessionReasons, setSupersessionReasons] = useState<Map<string, string>>(new Map());
  const [workingLoading, setWorkingLoading] = useState(false);

  // Open carton
  const [cartonCode, setCartonCode] = useState("");
  const [openingCarton, setOpeningCarton] = useState(false);

  // Selected carton (scan / evidence / lock)
  const [selectedCartonId, setSelectedCartonId] = useState("");
  const [cartonItems, setCartonItems] = useState<CartonItemRow[]>([]);
  const [scanEvents, setScanEvents] = useState<ScanEventRow[]>([]);

  const [scanLineId, setScanLineId] = useState("");
  const [scanBarcode, setScanBarcode] = useState("");
  const [scanBatchLot, setScanBatchLot] = useState("");
  const [scanQuantity, setScanQuantity] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanCorrelationId, setScanCorrelationId] = useState(() => crypto.randomUUID());

  const [netWeight, setNetWeight] = useState("");
  const [grossWeight, setGrossWeight] = useState("");
  const [evidencePhoto, setEvidencePhoto] = useState<File | null>(null);
  const [recordingEvidence, setRecordingEvidence] = useState(false);
  const [evidenceCorrelationId, setEvidenceCorrelationId] = useState(() => crypto.randomUUID());

  const [locking, setLocking] = useState(false);
  const [markingReady, setMarkingReady] = useState(false);
  const [lockCorrelationId, setLockCorrelationId] = useState(() => crypto.randomUUID());

  // DPL actions
  const [creatingDpl, setCreatingDpl] = useState(false);
  const [dplCreateCorrelationId, setDplCreateCorrelationId] = useState(() => crypto.randomUUID());
  const [supersedeReason, setSupersedeReason] = useState("");
  const [superseding, setSuperseding] = useState(false);
  const [supersedeCorrelationId, setSupersedeCorrelationId] = useState(() => crypto.randomUUID());
  const [submittingDpl, setSubmittingDpl] = useState(false);
  const [dplSubmitCorrelationId, setDplSubmitCorrelationId] = useState(() => crypto.randomUUID());

  // Throws after recording the error so a mutation handler awaiting this as
  // part of its authoritative-refresh postcondition can observe the failure
  // and avoid claiming a fully-reconciled success. Callers that only want the
  // side effect (initial load, manual refresh button) must swallow the
  // rejection themselves -- see the mount effect and refresh button below.
  const fetchRows = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await dispatchDb
        .from("b2b_dispatch_shipment_execution_view")
        .select("*")
        .order("consignment_number", { ascending: false })
        .limit(50);
      if (fetchError) throw fetchError;
      setRows((data ?? []) as ShipmentExecutionRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load governed dispatch consignments.");
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRows().catch(() => {});
  }, [fetchRows]);

  const loadHandoffs = useCallback(async () => {
    try {
      setHandoffs(await loadOpenConsignments());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the goods handed over.");
    }
  }, []);
  useEffect(() => { void loadHandoffs(); }, [loadHandoffs]);

  // Opened from an order: go straight to its latest shipment when there is one.
  useEffect(() => {
    if (!initialOrderId || workingConsignmentId) return;
    const match = rows.find((row) => row.order_id === initialOrderId);
    if (match) setWorkingConsignmentId(match.consignment_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the first load may choose for the user
  }, [rows, initialOrderId]);

  const workingRequestIdRef = useRef(0);
  const refreshWorkingConsignment = useCallback(async (consignmentId: string) => {
    const requestId = ++workingRequestIdRef.current;
    if (!consignmentId) {
      setCartons([]);
      setConsignmentLines([]);
      setDplVersions([]);
      setConsignmentCartonItems([]);
      setSupersessionReasons(new Map());
      return;
    }
    setWorkingLoading(true);
    try {
      const [cartonsRes, linesRes, dplRes, eventsRes] = await Promise.all([
        supabase
          .from("b2b_dispatch_cartons")
          .select(
            "id, carton_code, carton_sequence, status, net_weight, gross_weight, open_photo_ref, locked_by, locked_at, current_version",
          )
          .eq("consignment_id", consignmentId)
          .order("carton_sequence", { ascending: true }),
        supabase
          .from("b2b_dispatch_consignment_lines")
          .select("id, product_code, uom, accepted_ready_qty, packed_qty")
          .eq("consignment_id", consignmentId)
          .order("product_code", { ascending: true }),
        supabase
          .from("b2b_dispatch_packing_list_versions")
          .select(
            "id, version_number, status, submitted_to_finance_at, finance_check_state, superseded_by, generated_at, correlation_id",
          )
          .eq("consignment_id", consignmentId)
          .order("version_number", { ascending: false }),
        supabase
          .from("b2b_dispatch_events")
          .select("document_version_id, reason")
          .eq("consignment_id", consignmentId)
          .eq("event_type", "packing_list_superseded"),
      ]);
      if (cartonsRes.error) throw new Error(cartonsRes.error.message);
      if (linesRes.error) throw new Error(linesRes.error.message);
      if (dplRes.error) throw new Error(dplRes.error.message);
      if (eventsRes.error) throw new Error(eventsRes.error.message);
      if (requestId !== workingRequestIdRef.current) return;
      const nextCartons = (cartonsRes.data ?? []) as CartonRow[];
      setCartons(nextCartons);
      setConsignmentLines((linesRes.data ?? []) as ConsignmentLineRow[]);
      setDplVersions((dplRes.data ?? []) as DplVersionRow[]);
      const cartonIds = nextCartons.map((carton) => carton.id);
      if (cartonIds.length === 0) {
        setConsignmentCartonItems([]);
      } else {
        const itemsRes = await supabase
          .from("b2b_dispatch_carton_items")
          .select("id, carton_id, consignment_line_id, order_item_id, barcode_value, batch_lot, quantity, product_code, scanned_at")
          .in("carton_id", cartonIds)
          .order("scanned_at", { ascending: false });
        if (itemsRes.error) throw new Error(itemsRes.error.message);
        if (requestId !== workingRequestIdRef.current) return;
        setConsignmentCartonItems((itemsRes.data ?? []) as CartonItemRow[]);
      }
      const reasonMap = new Map<string, string>();
      for (const evt of (eventsRes.data ?? []) as { document_version_id: string | null; reason: string | null }[]) {
        if (evt.document_version_id && evt.reason) reasonMap.set(evt.document_version_id, evt.reason);
      }
      setSupersessionReasons(reasonMap);
    } catch (err) {
      if (requestId !== workingRequestIdRef.current) return;
      toast.error(err instanceof Error ? err.message : "Failed to load consignment detail.");
      throw err;
    } finally {
      if (requestId === workingRequestIdRef.current) setWorkingLoading(false);
    }
  }, []);

  useEffect(() => {
    // Invalidate every piece of the previous consignment's detail immediately
    // on selection change -- before the new consignment's data has loaded --
    // so a stale carton/line/DPL row from the old consignment is never left
    // rendered or selectable under the new workingConsignmentId, whether the
    // new load succeeds, fails, or is still pending.
    setCartons([]);
    setConsignmentLines([]);
    setDplVersions([]);
    setConsignmentCartonItems([]);
    setSupersessionReasons(new Map());
    setSelectedCartonId("");
    setCartonItems([]);
    setScanEvents([]);
    refreshWorkingConsignment(workingConsignmentId).catch(() => {});
  }, [workingConsignmentId, refreshWorkingConsignment]);

  const cartonRequestIdRef = useRef(0);
  const refreshCartonDetail = useCallback(async (cartonId: string) => {
    const requestId = ++cartonRequestIdRef.current;
    if (!cartonId) {
      setCartonItems([]);
      setScanEvents([]);
      return;
    }
    try {
      const [itemsRes, eventsRes] = await Promise.all([
        supabase
          .from("b2b_dispatch_carton_items")
          .select("id, carton_id, consignment_line_id, order_item_id, barcode_value, batch_lot, quantity, product_code, scanned_at")
          .eq("carton_id", cartonId)
          .order("scanned_at", { ascending: false }),
        supabase
          .from("b2b_dispatch_product_scan_events")
          .select("id, barcode_value, scan_result, reason, created_at")
          .eq("carton_id", cartonId)
          .order("created_at", { ascending: false })
          .limit(10),
      ]);
      if (itemsRes.error) throw new Error(itemsRes.error.message);
      if (eventsRes.error) throw new Error(eventsRes.error.message);
      if (requestId !== cartonRequestIdRef.current) return;
      setCartonItems((itemsRes.data ?? []) as CartonItemRow[]);
      setScanEvents((eventsRes.data ?? []) as ScanEventRow[]);
    } catch (err) {
      if (requestId !== cartonRequestIdRef.current) return;
      toast.error(err instanceof Error ? err.message : "Failed to load carton detail.");
      throw err;
    }
  }, []);

  useEffect(() => {
    refreshCartonDetail(selectedCartonId).catch(() => {});
  }, [selectedCartonId, refreshCartonDetail]);

  const workingHandoffs = handoffs.find((row) => row.id === workingConsignmentId) ?? null;
  const selectedCartonLocked = LOCKED_CARTON_STATUSES.has(cartons.find((carton) => carton.id === selectedCartonId)?.status ?? "");
  const productNames = new Map((workingHandoffs?.lines ?? []).map((line) => [line.product_code, line.product?.name ?? line.product_code]));
  const selectedCarton = cartons.find((c) => c.id === selectedCartonId) ?? null;
  const currentDplVersion = dplVersions.find((v) => v.status !== "superseded") ?? null;
  const sentToFinance = Boolean(currentDplVersion && currentDplVersion.status !== "generated");
  const supersededVersions = dplVersions.filter((v) => v.status === "superseded");
  const packingContracts = useMemo(() => {
    if (!workingConsignmentId || cartons.length === 0) return null;
    return evaluatePackingContracts({
      cartons: cartons.map((carton) => ({
        ...carton,
        consignment_id: workingConsignmentId,
        seal_reference: null,
      })),
      cartonItems: consignmentCartonItems,
      lines: consignmentLines,
      dplVersions: dplVersions.map((version) => ({
        ...version,
        consignment_id: workingConsignmentId,
      })),
    });
  }, [workingConsignmentId, cartons, consignmentCartonItems, consignmentLines, dplVersions]);

  const confirmAuthoritativeRefresh = useCallback(
    async (refresh: () => Promise<unknown>, failureMessage: string) => {
      try {
        await refresh();
        return true;
      } catch {
        toast.error(failureMessage);
        return false;
      }
    },
    [],
  );

  const workingNumber = rows.find((row) => row.consignment_id === workingConsignmentId)?.consignment_number ?? "";
  const nextCartonCode = workingNumber ? `${workingNumber}-C${String(cartons.length + 1).padStart(2, "0")}` : "";

  const handleOpenCarton = async () => {
    const trimmedCartonCode = cartonCode.trim() || nextCartonCode;
    if (!workingConsignmentId || !trimmedCartonCode) {
      toast.error("Choose a shipment first.");
      return;
    }
    setOpeningCarton(true);
    try {
      const { error: rpcError } = await dispatchGovernedRpc.rpc("open_b2b_dispatch_carton", {
        p_consignment_id: workingConsignmentId,
        p_carton_code: trimmedCartonCode,
      });
      if (rpcError) throw new Error(coreErrorText(rpcError));
      if (
        !(await confirmAuthoritativeRefresh(
          () => Promise.all([fetchRows(), refreshWorkingConsignment(workingConsignmentId)]),
          "Carton opened, but the consignment view could not be refreshed. Reload and verify before retrying.",
        ))
      ) {
        return;
      }
      toast.success("Carton opened.");
      setCartonCode("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to open the carton.");
    } finally {
      setOpeningCarton(false);
    }
  };

  /** Choosing the item fills in its batch and what is still to pack; both stay editable. */
  const chooseScanLine = (lineId: string) => {
    setScanLineId(lineId);
    const line = consignmentLines.find((row) => row.id === lineId);
    if (!line) return;
    const packed = consignmentCartonItems
      .filter((item) => item.consignment_line_id === lineId)
      .reduce((total, item) => total + Number(item.quantity), 0);
    const left = Number(line.accepted_ready_qty) - packed;
    setScanQuantity(left > 0 ? String(left) : "");
    const batch = workingHandoffs?.handoffs.flatMap((handoff) => handoff.lines)
      .find((handoffLine) => handoffLine.product_code === line.product_code && handoffLine.batch_lot)?.batch_lot;
    if (batch) setScanBatchLot(batch);
  };

  const handleScan = async () => {
    const barcode = scanBarcode.trim();
    const batchLot = scanBatchLot.trim();
    const qty = Number(scanQuantity);
    if (!selectedCartonId || !scanLineId) {
      toast.error("Select a carton and the consignment line being packed.");
      return;
    }
    if (!barcode || !batchLot) {
      toast.error("Barcode and batch/lot are required.");
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error("Scan quantity must be a positive number.");
      return;
    }
    setScanning(true);
    try {
      const { data, error: rpcError } = await dispatchGovernedRpc.rpc<{ scan_result: string; reason: string | null }>(
        "record_b2b_dispatch_carton_item_scan",
        {
          p_carton_id: selectedCartonId,
          p_consignment_line_id: scanLineId,
          p_barcode_value: barcode,
          p_batch_lot: batchLot,
          p_quantity: qty,
          p_correlation_id: scanCorrelationId,
        },
      );
      if (rpcError) throw new Error(coreErrorText(rpcError));
      if (data?.scan_result === "verified") {
        toast.success(`Scan verified: ${barcode}`);
      } else {
        toast.error(`Scan rejected (${data?.scan_result ?? "unknown"})${data?.reason ? `: ${data.reason}` : ""}`);
      }
      if (
        !(await confirmAuthoritativeRefresh(
          () => Promise.all([fetchRows(), refreshWorkingConsignment(workingConsignmentId), refreshCartonDetail(selectedCartonId)]),
          "Scan recorded, but the authoritative view could not be refreshed. Reload before retrying -- do not rescan.",
        ))
      ) {
        return;
      }
      setScanBarcode("");
      setScanBatchLot("");
      setScanQuantity("");
      setScanCorrelationId(crypto.randomUUID());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Scan failed.");
    } finally {
      setScanning(false);
    }
  };

  const handleRecordEvidence = async () => {
    if (!selectedCartonId) {
      toast.error("Select a carton first.");
      return;
    }
    if (!netWeight.trim() || !grossWeight.trim()) {
      toast.error("Net and gross weight are required.");
      return;
    }
    const net = Number(netWeight);
    const gross = Number(grossWeight);
    if (!Number.isFinite(net) || net < 0 || !Number.isFinite(gross) || gross < 0) {
      toast.error("Net and gross weight are required.");
      return;
    }
    if (!evidencePhoto && !selectedCarton?.open_photo_ref) {
      toast.error("A carton photo is required.");
      return;
    }
    const ALLOWED_PHOTO_TYPES: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
    };
    if (evidencePhoto) {
      const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
      if (!(evidencePhoto.type in ALLOWED_PHOTO_TYPES)) {
        toast.error("Carton photo must be a JPEG, PNG or WEBP image.");
        return;
      }
      if (evidencePhoto.size > MAX_PHOTO_BYTES) {
        toast.error("Carton photo must be 10 MB or smaller.");
        return;
      }
    }
    setRecordingEvidence(true);
    let uploadedRef: GovernedStorageReference | null = null;
    try {
      let photoRef = selectedCarton?.open_photo_ref ?? null;
      if (evidencePhoto) {
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError || !authData.user?.id) {
          throw new Error("Authenticated operator identity is required for governed uploads.");
        }
        uploadedRef = await executeGovernedUpload(
          supabase,
          {
            documentClass: "dispatch_carton_evidence",
            file: evidencePhoto,
            binding: { cartonId: selectedCartonId },
            actorUserId: authData.user.id,
            provenance: "central_admin_ui",
          },
          evidencePhoto,
        );
        photoRef = uploadedRef.canonicalRef;
      }
      const { error: rpcError } = await dispatchGovernedRpc.rpc("record_b2b_dispatch_carton_evidence", {
        p_carton_id: selectedCartonId,
        p_net_weight: net,
        p_gross_weight: gross,
        p_open_photo_ref: photoRef,
        p_correlation_id: evidenceCorrelationId,
      });
      if (rpcError) throw new Error(coreErrorText(rpcError));
      // The evidence RPC succeeded, so any uploaded photo is now referenced
      // by the governed record -- do not delete it even if the refresh
      // below fails.
      uploadedRef = null;
      if (
        !(await confirmAuthoritativeRefresh(
          () => Promise.all([fetchRows(), refreshWorkingConsignment(workingConsignmentId), refreshCartonDetail(selectedCartonId)]),
          "Evidence recorded, but the authoritative view could not be refreshed. Reload before retrying.",
        ))
      ) {
        return;
      }
      toast.success("Evidence recorded.");
      setNetWeight("");
      setGrossWeight("");
      setEvidencePhoto(null);
      setEvidenceCorrelationId(crypto.randomUUID());
    } catch (err) {
      if (uploadedRef) {
        await deleteGovernedObject(supabase, uploadedRef).catch((cleanupErr) => {
          console.error("Failed to delete orphaned carton evidence", cleanupErr);
        });
      }
      toast.error(err instanceof Error ? err.message : "Failed to record evidence.");
    } finally {
      setRecordingEvidence(false);
    }
  };

  const handleLockCarton = async () => {
    if (!selectedCarton) {
      toast.error("Select a carton first.");
      return;
    }
    if (!window.confirm(`Lock carton ${selectedCarton.carton_code}? Check its contents first.`)) return;
    setLocking(true);
    try {
      const { error: rpcError } = await dispatchGovernedRpc.rpc("lock_b2b_dispatch_carton", {
        p_carton_id: selectedCarton.id,
        p_expected_version: selectedCarton.current_version,
        p_correlation_id: lockCorrelationId,
      });
      if (rpcError) throw new Error(coreErrorText(rpcError));
      if (
        !(await confirmAuthoritativeRefresh(
          () => Promise.all([fetchRows(), refreshWorkingConsignment(workingConsignmentId), refreshCartonDetail(selectedCarton.id)]),
          "Carton locked, but the authoritative view could not be refreshed. Reload before retrying.",
        ))
      ) {
        return;
      }
      toast.success("Carton locked.");
      setLockCorrelationId(crypto.randomUUID());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to lock the carton. Reload and retry if the carton changed.");
    } finally {
      setLocking(false);
    }
  };

  const handleReadyToLoad = async () => {
    if (!selectedCarton) return;
    setMarkingReady(true);
    try {
      const { error: rpcError } = await dispatchGovernedRpc.rpc("mark_b2b_dispatch_carton_ready_to_load_v1", {
        p_carton_id: selectedCarton.id,
        p_expected_version: selectedCarton.current_version,
        p_correlation_id: `ready-to-load:${selectedCarton.id}:${selectedCarton.current_version}`,
      });
      if (rpcError) throw new Error(coreErrorText(rpcError, "Could not mark the carton ready to load."));
      if (
        !(await confirmAuthoritativeRefresh(
          () => Promise.all([fetchRows(), refreshWorkingConsignment(workingConsignmentId)]),
          "The carton is ready to load, but this page could not refresh. Reload it.",
        ))
      ) {
        return;
      }
      toast.success(`Carton ${selectedCarton.carton_code} is ready to load.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not mark the carton ready to load.");
    } finally {
      setMarkingReady(false);
    }
  };

  const handleCreateDpl = async () => {
    if (!workingConsignmentId) {
      toast.error("Select a consignment first.");
      return;
    }
    setCreatingDpl(true);
    try {
      const { error: rpcError } = await dispatchGovernedRpc.rpc("create_b2b_dispatch_packing_list", {
        p_consignment_id: workingConsignmentId,
        p_correlation_id: dplCreateCorrelationId,
      });
      if (rpcError) throw new Error(coreErrorText(rpcError));
      if (
        !(await confirmAuthoritativeRefresh(
          () => Promise.all([fetchRows(), refreshWorkingConsignment(workingConsignmentId)]),
          "Packing list generated, but the authoritative view could not be refreshed. Reload before retrying.",
        ))
      ) {
        return;
      }
      toast.success("Packing list generated.");
      setDplCreateCorrelationId(crypto.randomUUID());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to generate the packing list.");
    } finally {
      setCreatingDpl(false);
    }
  };

  const handleSupersedeDpl = async () => {
    const reason = supersedeReason.trim();
    if (!currentDplVersion) {
      toast.error("There is no current packing list version to correct.");
      return;
    }
    if (!reason) {
      toast.error("A correction reason is required.");
      return;
    }
    setSuperseding(true);
    try {
      const { error: rpcError } = await dispatchGovernedRpc.rpc("supersede_b2b_dispatch_packing_list", {
        p_consignment_id: workingConsignmentId,
        p_current_version_id: currentDplVersion.id,
        p_reason: reason,
        p_correlation_id: supersedeCorrelationId,
      });
      if (rpcError) throw new Error(coreErrorText(rpcError));
      if (
        !(await confirmAuthoritativeRefresh(
          () => Promise.all([fetchRows(), refreshWorkingConsignment(workingConsignmentId)]),
          "Packing list corrected, but the authoritative view could not be refreshed. Reload before retrying.",
        ))
      ) {
        return;
      }
      toast.success("Packing list corrected with a new version.");
      setSupersedeReason("");
      setSupersedeCorrelationId(crypto.randomUUID());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to correct the packing list.");
    } finally {
      setSuperseding(false);
    }
  };

  const handleSubmitDpl = async () => {
    if (!currentDplVersion) {
      toast.error("There is no current packing list version to submit.");
      return;
    }
    setSubmittingDpl(true);
    try {
      const { error: rpcError } = await dispatchGovernedRpc.rpc("submit_b2b_dispatch_packing_list_to_finance", {
        p_consignment_id: workingConsignmentId,
        p_version_id: currentDplVersion.id,
        p_correlation_id: dplSubmitCorrelationId,
      });
      if (rpcError) throw new Error(coreErrorText(rpcError));
      if (
        !(await confirmAuthoritativeRefresh(
          () => Promise.all([fetchRows(), refreshWorkingConsignment(workingConsignmentId)]),
          "Packing list submitted to Finance, but the authoritative view could not be refreshed. Reload to confirm before retrying.",
        ))
      ) {
        return;
      }
      toast.success("Packing list submitted to Finance.");
      setDplSubmitCorrelationId(crypto.randomUUID());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to submit the packing list to Finance.");
    } finally {
      setSubmittingDpl(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 pb-24" data-testid="macro-packing-carton-surface">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <PackageCheck className="h-7 w-7 text-primary" aria-hidden />
          <h1 className="text-xl font-bold tracking-tight">Dispatch</h1>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => { void loadHandoffs(); fetchRows().catch(() => {}); }} disabled={loading}>
          <RefreshCw className={`mr-1 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden />
          Refresh
        </Button>
      </header>

      {error ? <p className="text-xs text-destructive">{error}</p> : null}

      <StartShipmentCard
        initialOrderId={initialOrderId}
        onCreated={async (consignmentId) => {
          await Promise.all([fetchRows(), loadHandoffs()]);
          if (consignmentId) setWorkingConsignmentId(consignmentId);
        }}
      />

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Shipments</CardTitle>
          <CardDescription className="text-xs">
            Choose a shipment to receive its goods, pack the cartons and send the packing list to Finance.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1 sm:max-w-xs">
            <Label htmlFor="dispatch-working-consignment">Shipment being packed</Label>
            <ConsignmentSelect
              id="dispatch-working-consignment"
              rows={rows}
              value={workingConsignmentId}
              onValueChange={setWorkingConsignmentId}
            />
          </div>
          {!loading && rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{error ? "Shipments could not be read. Refresh to try again." : "No shipments yet."}</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Shipment</TableHead>
                    <TableHead>Order</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Cartons</TableHead>
                    <TableHead>To send / packed / sent</TableHead>
                    <TableHead>Finance</TableHead>
                    <TableHead>Problems</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow
                      key={row.consignment_id}
                      className={row.consignment_id === workingConsignmentId ? "bg-primary/5" : undefined}
                    >
                      <TableCell className="text-xs">{row.consignment_number}</TableCell>
                      <TableCell className="text-xs">{row.order_number}</TableCell>
                      <TableCell className="text-xs">{statusWords(row.consignment_status)}</TableCell>
                      <TableCell className="text-xs">{row.carton_count}</TableCell>
                      <TableCell className="text-xs">
                        {row.selected_qty} / {row.packed_qty} / {row.dispatched_qty}
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge variant={row.finance_status === "CLEARED" ? "default" : "outline"}>
                          {row.finance_status === "CLEARED" ? "Cleared" : "Not cleared"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">{row.open_exception_count}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {workingConsignmentId ? (
        <>
          {rows.find((row) => row.consignment_id === workingConsignmentId)?.consignment_status === "dispatched" ? (
            <p role="status" className="rounded-xl border p-4 text-sm">
              Every carton has left the gate.{" "}
              <Link to="/admin/dispatch-finalization" className="font-medium text-primary underline underline-offset-4">Record the departure</Link>
            </p>
          ) : null}
          {workingHandoffs ? (
            receivableHandoffs(workingHandoffs).length > 0 ? (
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">Goods to receive</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  {receivableHandoffs(workingHandoffs).map((handoff) => (
                    <ReceiveHandoffCard
                      key={handoff.id}
                      consignment={workingHandoffs}
                      handoff={handoff}
                      onReceived={() => Promise.all([loadHandoffs(), fetchRows(), refreshWorkingConsignment(workingConsignmentId)])}
                    />
                  ))}
                </CardContent>
              </Card>
            ) : workingHandoffs.lines.some((line) => Number(line.accepted_ready_qty) < Number(line.selected_qty)) ? (
              <p role="status" className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                Waiting for Ready Goods to hand over {workingHandoffs.lines.some((line) => Number(line.accepted_ready_qty) > 0) ? "the rest of the goods" : "the goods"}.
              </p>
            ) : null
          ) : null}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Cartons</CardTitle>
              <CardDescription className="text-xs">
                Open a carton, then select it to scan what goes in, weigh it, photograph it and lock it.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label htmlFor="dispatch-carton-code">Carton code</Label>
                  <Input
                    id="dispatch-carton-code"
                    value={cartonCode}
                    onChange={(e) => setCartonCode(e.target.value)}
                    placeholder={nextCartonCode}
                  />
                </div>
                <Button type="button" disabled={openingCarton || workingLoading} onClick={() => void handleOpenCarton()}>
                  {openingCarton ? "Opening…" : "Open carton"}
                </Button>
              </div>

              {workingLoading ? (
                <p className="text-xs text-muted-foreground">Loading cartons…</p>
              ) : cartons.length === 0 ? (
                <p className="text-xs text-muted-foreground">No cartons opened yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Carton</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Net / Gross</TableHead>
                        <TableHead>Locked</TableHead>
                        <TableHead />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {cartons.map((carton) => (
                        <TableRow key={carton.id} className={carton.id === selectedCartonId ? "bg-primary/5" : undefined}>
                          <TableCell className="text-xs">{carton.carton_code}</TableCell>
                          <TableCell className="text-xs">
                            <Badge variant={LOCKED_CARTON_STATUSES.has(carton.status) ? "default" : "outline"}>
                              {statusWords(carton.status)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs">
                            {carton.net_weight ?? "—"} / {carton.gross_weight ?? "—"}
                          </TableCell>
                          <TableCell className="text-xs">
                            {carton.locked_at ? <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-label="Locked" /> : "—"}
                          </TableCell>
                          <TableCell>
                            <Button type="button" size="sm" variant="outline" onClick={() => setSelectedCartonId(carton.id)}>
                              {carton.id === selectedCartonId ? "Selected" : "Select"}
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          {selectedCarton ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">
                  Carton {selectedCarton.carton_code}: {statusWords(selectedCarton.status).toLowerCase()}
                </CardTitle>
                {selectedCartonLocked ? null : (
                  <CardDescription className="text-xs">Scan what goes in, add the weight and a photo, then lock it.</CardDescription>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2 rounded-lg border p-3">
                  {selectedCartonLocked ? null : <>
                  <p className="text-sm font-semibold">Scan a product</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="dispatch-scan-line">Item</Label>
                      <Select value={scanLineId} onValueChange={chooseScanLine}>
                        <SelectTrigger id="dispatch-scan-line">
                          <SelectValue placeholder="Select the product being packed" />
                        </SelectTrigger>
                        <SelectContent>
                          {consignmentLines.map((line) => (
                            <SelectItem key={line.id} value={line.id}>
                              {productNames.get(line.product_code) ?? line.product_code} ({line.packed_qty} of {line.accepted_ready_qty} packed)
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="dispatch-scan-barcode">Barcode</Label>
                      <Input
                        id="dispatch-scan-barcode"
                        value={scanBarcode}
                        onChange={(e) => setScanBarcode(e.target.value)}
                        placeholder="Scan or type barcode"
                        autoFocus
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="dispatch-scan-batch">Batch / lot</Label>
                      <Input id="dispatch-scan-batch" value={scanBatchLot} onChange={(e) => setScanBatchLot(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="dispatch-scan-qty">Quantity</Label>
                      <Input
                        id="dispatch-scan-qty"
                        type="number"
                        min="0"
                        value={scanQuantity}
                        onChange={(e) => setScanQuantity(e.target.value)}
                      />
                    </div>
                  </div>
                  <Button type="button" disabled={scanning} onClick={() => void handleScan()}>
                    <ScanLine className="mr-1 h-4 w-4" aria-hidden />
                    {scanning ? "Scanning…" : "Record scan"}
                  </Button>
                  </>}

                  {scanEvents.length > 0 && !selectedCartonLocked ? (
                    <div className="mt-2 space-y-1">
                      <p className="text-xs font-semibold text-muted-foreground">Recent scans</p>
                      {scanEvents.map((evt) => (
                        <div key={evt.id} className="flex items-center justify-between text-xs">
                          <span className="font-mono">{evt.barcode_value}</span>
                          <Badge variant={evt.scan_result === "verified" ? "default" : "destructive"} className="text-[10px]">
                            {evt.scan_result === "verified" ? "OK" : evt.scan_result}
                            {evt.reason ? `: ${evt.reason}` : ""}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {cartonItems.length > 0 ? (
                    <div className="mt-2 space-y-1">
                      <p className="text-xs font-semibold text-muted-foreground">Carton contents</p>
                      {cartonItems.map((item) => (
                        <div key={item.id} className="flex justify-between text-xs">
                          <span>
                            {productNames.get(item.product_code) ?? item.product_code} (batch {item.batch_lot})
                          </span>
                          <span className="font-mono">{item.quantity}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>

                {selectedCartonLocked ? null : (
                <div className="space-y-2 rounded-lg border p-3">
                  <p className="text-sm font-semibold">Weight and photo</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="dispatch-net-weight">Net weight (kg)</Label>
                      <Input id="dispatch-net-weight" type="number" min="0" value={netWeight} onChange={(e) => setNetWeight(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="dispatch-gross-weight">Gross weight (kg)</Label>
                      <Input
                        id="dispatch-gross-weight"
                        type="number"
                        min="0"
                        value={grossWeight}
                        onChange={(e) => setGrossWeight(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="dispatch-evidence-photo">Carton photo</Label>
                    <Input
                      id="dispatch-evidence-photo"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      capture="environment"
                      onChange={(e) => setEvidencePhoto(e.target.files?.[0] ?? null)}
                    />
                    {selectedCarton.open_photo_ref ? (
                      <p className="text-xs text-muted-foreground">A photo is already on file for this carton.</p>
                    ) : null}
                  </div>
                  <Button type="button" disabled={recordingEvidence} onClick={() => void handleRecordEvidence()}>
                    {recordingEvidence ? "Saving…" : "Save weight and photo"}
                  </Button>
                </div>
                )}

                <Button
                  type="button"
                  className="w-full bg-emerald-600 hover:bg-emerald-700"
                  disabled={locking || LOCKED_CARTON_STATUSES.has(selectedCarton.status)}
                  onClick={() => void handleLockCarton()}
                >
                  <Lock className="mr-1 h-4 w-4" aria-hidden />
                  {LOCKED_CARTON_STATUSES.has(selectedCarton.status)
                    ? "Carton locked"
                    : locking
                      ? "Locking…"
                      : "Lock carton"}
                </Button>
                {READY_TO_LOAD_FROM.has(selectedCarton.status) ? (
                  <div>
                    <Button type="button" variant="outline" className="min-h-11 w-full" disabled={markingReady} onClick={() => void handleReadyToLoad()}>
                      {markingReady ? "Saving…" : "Ready to load"}
                    </Button>
                    <p className="mt-1 text-xs text-muted-foreground">Works once Finance has issued the final invoice, the e-way bill and the dispatch clearance.</p>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {packingContracts && workingConsignmentId && !sentToFinance ? (
            <Card data-testid="macro-packing-contract-truth">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <ShieldAlert className="h-4 w-4 text-amber-600" aria-hidden />
                  Before you send the packing list
                </CardTitle>
                <CardDescription className="text-xs">
                  Checked against the scanned cartons.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {packingContracts.allOk ? (
                  <p className="text-emerald-700">Cartons, quantities and packing list agree.</p>
                ) : (
                  <ul className="list-disc space-y-1 pl-4 text-destructive">
                    {[
                      ...packingContracts.uniqueness.violations,
                      ...packingContracts.quantity.violations,
                      ...packingContracts.dplChain.violations,
                    ].map((violation) => (
                      <li key={`${violation.code}:${violation.message}`}>{violation.message}</li>
                    ))}
                  </ul>
                )}
                {!packingContracts.financeHandoff.eligible ? (
                  <p className="text-amber-800">
                    Still needed before Finance: {packingContracts.financeHandoff.blockers.join("; ")}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Packing list</CardTitle>
              <CardDescription className="text-xs">
                Lock every carton first. Finance makes the final invoice from this list.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {currentDplVersion ? (
                <div className="rounded-lg border p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold">Version {currentDplVersion.version_number}</p>
                    <Badge variant={currentDplVersion.status === "submitted_to_finance" ? "default" : "outline"}>
                      {statusWords(currentDplVersion.status)}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Finance check: {statusWords(currentDplVersion.finance_check_state).toLowerCase()}
                    {currentDplVersion.submitted_to_finance_at
                      ? `, sent ${new Date(currentDplVersion.submitted_to_finance_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}`
                      : ""}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No packing list yet for this shipment.</p>
              )}

              {sentToFinance ? null : (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={creatingDpl || workingLoading || !!currentDplVersion}
                  onClick={() => void handleCreateDpl()}
                >
                  {creatingDpl ? "Generating…" : "Create packing list"}
                </Button>
                <Button
                  type="button"
                  className="bg-emerald-600 hover:bg-emerald-700"
                  disabled={submittingDpl || !currentDplVersion || currentDplVersion.status !== "generated"}
                  onClick={() => void handleSubmitDpl()}
                >
                  {submittingDpl ? "Sending…" : "Send to Finance"}
                </Button>
              </div>
              )}

              {currentDplVersion && currentDplVersion.finance_check_state !== "verified" ? (
                <div className="space-y-2 rounded-lg border p-3">
                  <p className="text-xs font-semibold">Something wrong on this list?</p>
                  <Textarea
                    placeholder="Reason for correction (required)"
                    value={supersedeReason}
                    onChange={(e) => setSupersedeReason(e.target.value)}
                  />
                  <Button type="button" variant="outline" disabled={superseding} onClick={() => void handleSupersedeDpl()}>
                    {superseding ? "Correcting…" : "Replace with a corrected list"}
                  </Button>
                </div>
              ) : null}

              {supersededVersions.length > 0 ? (
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-muted-foreground">Earlier versions</p>
                  {supersededVersions.map((version) => (
                    <div key={version.id} className="flex items-center justify-between text-xs">
                      <span>Version {version.version_number}, replaced</span>
                      {supersessionReasons.get(version.id) ? (
                        <span className="text-muted-foreground">Reason: {supersessionReasons.get(version.id)}</span>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </>
      ) : (
        <Card className="border-dashed">
          <CardContent className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
            <PackageCheck className="h-4 w-4" aria-hidden />
            Choose a shipment above to pack its cartons.
          </CardContent>
        </Card>
      )}
    </div>
  );
}
