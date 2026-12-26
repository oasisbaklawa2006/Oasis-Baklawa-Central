import { useEffect, useRef, useState } from "react";
import { Loader2, ScanLine, ShieldAlert, ShieldCheck, Truck } from "lucide-react";
import { toast } from "sonner";
import { coreErrorText } from "@/lib/coreErrorText";
import { executeGovernedUpload } from "@/lib/document-storage";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { canRecordDispatchEvidence } from "@/lib/auth/securityGatePolicy";
import { recordB2bDispatchGateScan, releaseB2bCartonAtDispatchGate } from "@/lib/order-authority/gateExitAuthorityClient";
import {
  getFinanceExitFacts,
  recordDispatchProof,
  type DispatchTransportMode,
  type FinanceExitFacts,
} from "@/lib/order-authority/financeExitAuthorityClient";
import {
  assessDispatchCustomerCommunicationEligibility,
  DISPATCH_WHATSAPP_COMMISSIONED,
  recordGovernedCustomerDispatchCommunication,
} from "@/lib/order-authority/dispatchCustomerCommunicationClient";
import { escapeGateBarcodeIlikeLiteral, gateScanCorrelationId, matchUniqueCaseInsensitiveGateCarton } from "@/utils/gateScanEvidence";

type ScreenState = "idle" | "success" | "error" | "duplicate";
type HistoryRow = { id: string; barcode: string; consignment: string; status: ScreenState; message: string; scannedAt: Date };

const toIso = (value: string, field: string) => {
  if (!value) throw new Error(`${field} is required`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`${field} is invalid`);
  return date.toISOString();
};
/** What the datetime field shows for "now" in the operator's own time zone. */
const localNow = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const PROOF_FIELD = "w-full rounded-md border border-ops-border/40 bg-ops-espresso px-3 py-2.5 text-base";
const deadlineLabel = (value: string | null) => {
  if (!value) return "Unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(date);
};

const AdminB2bSecurityGate = () => {
  const { user, role } = useAuth();
  // Core lets dispatch staff and admins record the departure; gate staff only scan cartons out.
  const canRecordDeparture = canRecordDispatchEvidence(role);
  const [input, setInput] = useState("");
  const [processing, setProcessing] = useState(false);
  const [dispatchProofProcessing, setDispatchProofProcessing] = useState(false);
  const [customerCommProcessing, setCustomerCommProcessing] = useState(false);
  const [customerCommComplete, setCustomerCommComplete] = useState(false);
  const [state, setState] = useState<ScreenState>("idle");
  const [message, setMessage] = useState("Scan the barcode on the carton.");
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [latestScannedOrderId, setLatestScannedOrderId] = useState("");
  const [handoffFacts, setHandoffFacts] = useState<FinanceExitFacts | null>(null);
  const [transporter, setTransporter] = useState("");
  const [transportMode, setTransportMode] = useState<DispatchTransportMode>("ROAD");
  const [lrAwbBilty, setLrAwbBilty] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [trackingReference, setTrackingReference] = useState("");
  const [scannedCarton, setScannedCarton] = useState<{ id: string; orderLabel: string } | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [dispatchedAt, setDispatchedAt] = useState(localNow);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const active = document.activeElement;
      if (inputRef.current && (active === document.body || active == null)) inputRef.current.focus();
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  const addHistory = (barcode: string, consignment: string, status: ScreenState, text: string) => {
    setHistory((rows) => [{ id: crypto.randomUUID(), barcode, consignment, status, message: text, scannedAt: new Date() }, ...rows].slice(0, 12));
  };

  const resetLater = () => window.setTimeout(() => {
    setState("idle");
    setMessage("Scan the next carton.");
  }, 3500);

  const handleScan = async (event: React.FormEvent) => {
    event.preventDefault();
    const barcode = input.trim();
    if (!barcode || processing) return;
    setInput("");
    setProcessing(true);
    try {
      // A text unique index permits differently cased duplicates. Core compares
      // case-insensitively, so require exactly one literal case-folded match.
      // Two ambiguous cartons must fail closed even if one exactly matches input.
      const { data: matchingCartons, error: cartonError } = await supabase
        .from("b2b_dispatch_cartons")
        .select("id,carton_code,status,consignment_id")
        .ilike("carton_code", escapeGateBarcodeIlikeLiteral(barcode))
        .limit(2);
      const carton = matchUniqueCaseInsensitiveGateCarton(matchingCartons, barcode);
      if (cartonError || !carton) {
        setState("error");
        setMessage(`${barcode} is not one of our cartons.`);
        addHistory(barcode, "Unknown", "error", "Not one of our cartons.");
        return;
      }

      const { data: consignment, error: consignmentError } = await supabase
        .from("b2b_dispatch_consignments")
        .select("order_id,consignment_number,status")
        .eq("id", carton.consignment_id)
        .single();
      if (consignmentError || !consignment) throw new Error(consignmentError?.message || "This carton has no shipment.");
      if (latestScannedOrderId && latestScannedOrderId !== consignment.order_id) setHandoffFacts(null);
      setLatestScannedOrderId(consignment.order_id);
      setScannedCarton({ id: carton.id, orderLabel: consignment.consignment_number });

      if (carton.status === "handed_over") {
        setState("duplicate");
        setMessage(`${carton.carton_code} has already left.`);
        addHistory(barcode, consignment.consignment_number, "duplicate", "Already left.");
        return;
      }

      // Stable, case-insensitive retry key; Core derives actor/order/provenance.
      // Fail closed if the governed RPC is unavailable; never fall back to direct insert.
      const idempotencyKey = gateScanCorrelationId(carton.id, barcode.toLowerCase());
      const scan = await recordB2bDispatchGateScan(carton.id, barcode, idempotencyKey);
      const result = await releaseB2bCartonAtDispatchGate(carton.id, scan.scanId);
      if (!result.ok) {
        const blockerText = result.blockers.map((blocker) => coreErrorText(blocker.message || blocker.code)).join(" ") || "This carton may not leave yet.";
        // operational_scan_records is immutable evidence. The authoritative
        // denied outcome is already append-only in b2b_dispatch_gate_decisions;
        // never rewrite the scan row after Core evaluates it.
        setState("error");
        setMessage(blockerText);
        addHistory(barcode, consignment.consignment_number, "error", blockerText);
        return;
      }

      // The immutable scan remains "scanned". Successful release truth is the
      // append-only b2b_dispatch_gate_decisions row written by Core.
      setState("success");
      setMessage(`${carton.carton_code} may leave.`);
      addHistory(barcode, consignment.consignment_number, "success", "May leave.");
    } catch (error) {
      setState("error");
      const text = coreErrorText(error, "The scan was not saved. Scan it again.");
      setMessage(text);
      toast.error(text);
    } finally {
      setProcessing(false);
      resetLater();
    }
  };

  const evidenceOrder = () => {
    const orderId = latestScannedOrderId.trim();
    if (!orderId) throw new Error("Scan a carton first.");
    return orderId;
  };

  const freezeDispatchProof = async () => {
    if (!user?.id) {
      toast.error("Sign in again.");
      return;
    }
    if (!photo) {
      toast.error("Take a photo of the loaded vehicle or the LR first.");
      return;
    }
    setDispatchProofProcessing(true);
    try {
      const orderId = evidenceOrder();
      if (!scannedCarton) throw new Error("Scan a carton first.");
      const stored = await executeGovernedUpload(
        supabase,
        { documentClass: "dispatch_carton_evidence", file: photo, binding: { orderId, cartonId: scannedCarton.id }, actorUserId: user.id, provenance: "central_admin_ui" },
        photo,
      );
      await recordDispatchProof({
        orderId,
        transporter,
        transportMode,
        lrAwbBilty,
        vehicleNumber,
        driverName,
        driverPhone,
        trackingReference,
        evidenceReferences: [stored.canonicalRef],
        dispatchedAt: toIso(dispatchedAt, "Departure time"),
        actorId: user.id,
      });
      const facts = await getFinanceExitFacts(orderId);
      setHandoffFacts(facts);
      setCustomerCommComplete(false);
      toast.success("Departure saved.");
    } catch (error) {
      toast.error(coreErrorText(error, "The departure was not saved."));
    } finally {
      setDispatchProofProcessing(false);
    }
  };

  // S09 (Confirmed receipt), S06 (Duplicate) and S07 (Held/blocked) get visually distinct
  // bands from the approved palette -- duplicate is a warning (already handled), not the
  // same hard-stop severity as a genuine block.
  const visual = state === "success"
    ? { bg: "bg-ops-olive-leaf", text: "text-ops-inverse", messageText: "text-ops-inverse/80", Icon: ShieldCheck, title: "MAY LEAVE" }
    : state === "duplicate"
      ? { bg: "bg-ops-sunlit-clay", text: "text-ops-espresso", messageText: "text-ops-espresso/80", Icon: ShieldAlert, title: "ALREADY LEFT" }
      : state === "error"
        ? { bg: "bg-ops-error-ink", text: "text-ops-inverse", messageText: "text-ops-inverse/80", Icon: ShieldAlert, title: "STOP" }
        : { bg: "bg-ops-secondary-ink", text: "text-ops-inverse", messageText: "text-ops-inverse/80", Icon: ScanLine, title: "SCAN CARTON" };

  const sendCustomerDispatchCommunication = async () => {
    if (!DISPATCH_WHATSAPP_COMMISSIONED) {
      toast.warning("The automatic WhatsApp message is not switched on yet.");
      return;
    }
    if (!user?.id) {
      toast.error("Sign in again.");
      return;
    }
    setCustomerCommProcessing(true);
    try {
      const orderId = evidenceOrder();
      const result = await recordGovernedCustomerDispatchCommunication({
        orderId,
        trackingNumber: trackingReference || lrAwbBilty,
      });
      setCustomerCommComplete(true);
      toast.success(
        result.alreadyRecorded
          ? "The customer was already told."
          : "The customer has been told.",
      );
    } catch (error) {
      toast.error(coreErrorText(error, "The message was not sent."));
    } finally {
      setCustomerCommProcessing(false);
    }
  };

  const communicationEligibility = assessDispatchCustomerCommunicationEligibility(handoffFacts);
   const roadCredentialsRequired = transportMode === "ROAD";
  const vehicleRequired = roadCredentialsRequired || transportMode === "CUSTOMER_PICKUP";

  return (
    <div className="appverse-shell min-h-screen bg-ops-espresso text-ops-inverse lg:flex font-ui">
      <section className={`flex min-h-[55vh] flex-1 lg:min-h-screen flex-col items-center justify-center p-8 transition-colors ${visual.bg}`}>
        <visual.Icon className={`mb-6 h-28 w-28 ${visual.text}`} strokeWidth={1.5} />
        <h1 className={`text-center text-5xl font-semibold tracking-tight md:text-7xl ${visual.text}`}>{visual.title}</h1>
        <p className={`mt-5 max-w-3xl text-center text-lg font-medium ${visual.messageText}`}>{message}</p>
        <form onSubmit={(event) => { void handleScan(event); }} className="mt-10 w-full max-w-xl">
          <input ref={inputRef} value={input} onChange={(event) => { setInput(event.target.value); }} autoFocus autoComplete="off"
            data-testid="macro-security-gate-scanner"
            aria-label="Carton barcode" placeholder="Carton barcode" className="w-full rounded-2xl border border-ops-inverse/20 bg-ops-espresso/40 px-5 py-5 text-center font-mono text-xl text-ops-inverse outline-none focus:border-ops-inverse" />
        </form>
        {processing && <p className="mt-5 text-sm"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />Checking…</p>}
      </section>

      <aside className="w-full border-l border-ops-border/30 bg-ops-secondary-ink p-5 lg:w-[480px] lg:max-h-screen lg:overflow-auto">
        <h2 className="font-semibold">Scanned today</h2>
        <div className="mt-4 space-y-2">
          {history.length === 0 && <p className="text-sm text-ops-olive-grey">Nothing scanned yet.</p>}
          {history.map((row) => (
            <div key={row.id} className="rounded-lg border border-ops-border/30 bg-ops-espresso p-3">
              <div className="flex items-center justify-between gap-3"><span className="font-mono text-sm">{row.barcode}</span><span className={row.status === "success" ? "text-ops-gold-highlight" : "text-ops-copperwood"}>{row.status === "success" ? "Out" : row.status === "duplicate" ? "Repeat" : "Stopped"}</span></div>
              <p className="mt-1 text-xs text-ops-olive-grey">{row.consignment}</p>
              <p className="mt-1 text-xs text-ops-inverse/80">{row.message}</p>
              <p className="mt-1 text-xs text-ops-olive-grey">{row.scannedAt.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</p>
            </div>
          ))}
        </div>

        {canRecordDeparture ? <>
        <div className="mt-6 border-t border-ops-border/30 pt-5" data-testid="macro-security-gate-dispatch-proof">
          <h2 className="flex items-center gap-2 font-semibold"><Truck className="h-4 w-4" aria-hidden /> Record the departure</h2>
          <p className="mt-1 text-sm text-ops-olive-grey">
            {scannedCarton ? `${scannedCarton.orderLabel}. Do this after every carton of the order is scanned out.` : "Scan the cartons first, then fill this in."}
          </p>
          <div className="mt-3 space-y-2">
            <input aria-label="Transporter" value={transporter} onChange={(event) => { setTransporter(event.target.value); }} placeholder="Transporter" className={PROOF_FIELD} />
            <select aria-label="How it travels" value={transportMode} onChange={(event) => { setTransportMode(event.target.value as DispatchTransportMode); }} className={PROOF_FIELD}>
              <option value="ROAD">Road</option><option value="COURIER">Courier</option><option value="AIR">Air</option><option value="RAIL">Rail</option><option value="HAND_CARRY">Hand carry</option><option value="CUSTOMER_PICKUP">Customer pickup</option><option value="OTHER">Other</option>
            </select>
            <input value={lrAwbBilty} onChange={(event) => { setLrAwbBilty(event.target.value); }} aria-label="LR, AWB or bilty number" placeholder="LR, AWB or bilty number" className={PROOF_FIELD} />
            <input value={vehicleNumber} onChange={(event) => { setVehicleNumber(event.target.value); }} aria-label="Vehicle number" placeholder={vehicleRequired ? "Vehicle number" : "Vehicle number, if any"} className={PROOF_FIELD} />
            <input value={driverName} onChange={(event) => { setDriverName(event.target.value); }} aria-label="Driver name" placeholder={roadCredentialsRequired ? "Driver name" : "Driver name, if any"} className={PROOF_FIELD} />
            <input value={driverPhone} onChange={(event) => { setDriverPhone(event.target.value); }} type="tel" aria-label="Driver phone" placeholder={roadCredentialsRequired ? "Driver phone" : "Driver phone, if any"} className={PROOF_FIELD} />
            <input value={trackingReference} onChange={(event) => { setTrackingReference(event.target.value); }} aria-label="Tracking number" placeholder="Tracking number, if any" className={PROOF_FIELD} />
            <label className="block space-y-1 text-sm">
              <span>Photo of the loaded vehicle or LR</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => { setPhoto(event.target.files?.[0] ?? null); }} className={PROOF_FIELD} />
            </label>
            <input aria-label="Left at" type="datetime-local" value={dispatchedAt} onChange={(event) => { setDispatchedAt(event.target.value); }} className={PROOF_FIELD} />
            <button type="button" onClick={() => { void freezeDispatchProof(); }} disabled={dispatchProofProcessing || !latestScannedOrderId || !!handoffFacts?.dispatchProofId}
              className="min-h-11 w-full rounded-md bg-ops-olive-leaf px-3 py-2 text-base font-semibold text-ops-inverse disabled:opacity-50">
              {dispatchProofProcessing && <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />}{handoffFacts?.dispatchProofId ? "Departure saved" : "Save departure"}
            </button>
          </div>
        </div>

        <div className="mt-6 border-t border-ops-border/30 pt-5" data-testid="macro-security-gate-complaint-window">
          <h3 className="font-semibold">Complaint period</h3>
          <p className="mt-1 text-xs text-ops-olive-grey">The customer has 10 days from the final invoice date. The departure never starts, restarts or extends it.</p>
          {handoffFacts?.dispatchProofId ? (
            <div className="mt-3 rounded-lg border border-ops-olive-leaf/50 bg-ops-black-forest/40 p-3 text-xs">
              <p className="font-semibold text-ops-gold-highlight">Departure saved</p>
              <p className="mt-2 text-ops-inverse/80">Invoice: {handoffFacts.invoiceNumber ?? "—"} · {handoffFacts.invoiceDate ?? "—"}</p>
              <p className="mt-1 text-ops-inverse/80">Complaints until: {deadlineLabel(handoffFacts.complaintDeadline)}</p>
              <p className="mt-1 text-ops-inverse/80">{handoffFacts.complaintWindowOpen ? "Still open" : "Over"}</p>
              {customerCommComplete ? (
                <p className="mt-2 text-ops-gold-highlight">The customer has been told.</p>
              ) : (
                <>
                  <p className="mt-2 text-ops-sunlit-clay">
                    {!DISPATCH_WHATSAPP_COMMISSIONED
                      ? "The automatic WhatsApp message to the customer is not switched on yet."
                      : (communicationEligibility.reason ?? "Tell the customer the goods have left.")}
                  </p>
                  <button
                    type="button"
                    data-testid="macro-security-gate-customer-comm"
                    onClick={() => { void sendCustomerDispatchCommunication(); }}
                    disabled={customerCommProcessing || !communicationEligibility.eligible || !DISPATCH_WHATSAPP_COMMISSIONED}
                    className="mt-3 w-full rounded-md bg-ops-champagne text-ops-espresso px-3 py-2 text-sm font-semibold disabled:opacity-50"
                  >
                    {customerCommProcessing && <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />}
                    Tell the customer
                  </button>
                </>
              )}
            </div>
          ) : <p className="mt-3 text-xs text-ops-olive-grey/70">Shown after the departure is saved.</p>}
        </div>
        </> : (
          <p className="mt-6 border-t border-ops-border/30 pt-5 text-sm text-ops-olive-grey">When every carton is out, tell Dispatch. They record the departure.</p>
        )}
      </aside>
    </div>
  );
};

export default AdminB2bSecurityGate;