import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { OrderDocumentField } from "@/components/admin/OrderDocumentField";
import { coreErrorText } from "@/lib/coreErrorText";
import { releaseOrderToDispatched } from "@/lib/order-authority/orderAuthorityClient";
import { useAuth } from "@/hooks/useAuth";
import { canRecordDispatchEvidence } from "@/lib/auth/securityGatePolicy";
import {
  listOrdersAwaitingDispatchProof,
  recordDispatchProof,
  type DispatchTransportMode,
  type OrderAwaitingDispatchProof,
} from "@/lib/order-authority/financeExitAuthorityClient";

const MODES: { value: DispatchTransportMode; label: string }[] = [
  { value: "ROAD", label: "Road" },
  { value: "COURIER", label: "Courier" },
  { value: "AIR", label: "Air" },
  { value: "RAIL", label: "Rail" },
  { value: "HAND_CARRY", label: "Hand carry" },
  { value: "CUSTOMER_PICKUP", label: "Customer pickup" },
  { value: "OTHER", label: "Other" },
];

const REFUSALS = new Map([
  ["DISPATCH_PROOF_ALREADY_FROZEN", "Someone has already recorded this dispatch."],
  ["DISPATCH_PROOF_EVIDENCE_REQUIRED", "Check the details. The dispatch time can't be in the future."],
  ["DISPATCH_PROOF_GATE_LINEAGE_INCOMPLETE", "Some cartons have no gate release on record."],
  ["DISPATCH_PROOF_GATE_RELEASE_INCOMPLETE", "Security has not released every carton of this order yet."],
  ["FINAL_INVOICE_NOT_FOUND", "This order has no issued final invoice. Ask Finance to check it first."],
]);

function refusalText(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message.startsWith("NOT_AUTHORIZED")) return "Only dispatch managers and admins can record a dispatch.";
  return REFUSALS.get(message) ?? coreErrorText(error, "The dispatch was not saved.");
}

const EMPTY = {
  transporter: "",
  lrAwbBilty: "",
  vehicleNumber: "",
  driverName: "",
  driverPhone: "",
  trackingReference: "",
  evidence: "",
  dispatchedAt: "",
};

/** Moves the order to dispatched. The record above is already saved, so a refusal here only leaves the button. */
async function markDispatched(order: OrderAwaitingDispatchProof): Promise<void> {
  const name = order.orderNumber ?? "The order";
  try {
    await releaseOrderToDispatched(order.orderId);
    toast.success(`${name} is dispatched.`);
  } catch (error) {
    toast.error(`${name}: the departure is saved, but the order was not marked dispatched. ${coreErrorText(error)}`);
  }
}

function DispatchForm({
  order,
  actorId,
  onRecorded,
}: {
  order: OrderAwaitingDispatchProof;
  actorId: string;
  onRecorded: () => void;
}) {
  const [values, setValues] = useState(EMPTY);
  const [transportMode, setTransportMode] = useState<DispatchTransportMode>("ROAD");
  const [photo, setPhoto] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isRoad = transportMode === "ROAD";
  const fields: { key: keyof typeof EMPTY; label: string; value: string; required: boolean; type?: string }[] = [
    { key: "transporter", label: "Transporter", value: values.transporter, required: true },
    { key: "lrAwbBilty", label: "LR, AWB or bilty number", value: values.lrAwbBilty, required: true },
    { key: "vehicleNumber", label: "Vehicle number", value: values.vehicleNumber, required: isRoad || transportMode === "CUSTOMER_PICKUP" },
    { key: "driverName", label: "Driver name", value: values.driverName, required: isRoad },
    { key: "driverPhone", label: "Driver phone", value: values.driverPhone, required: isRoad },
    { key: "trackingReference", label: "Tracking number", value: values.trackingReference, required: false },
    { key: "evidence", label: "Gate pass number", value: values.evidence, required: false },
    { key: "dispatchedAt", label: "Left the gate on", value: values.dispatchedAt, required: true, type: "datetime-local" },
  ];
  const evidenceReferences = [values.evidence.trim(), photo].filter(Boolean);
  const incomplete = evidenceReferences.length === 0 || fields.some(({ value, required }) => required && !value.trim());

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (incomplete || saving) return;
    setSaving(true);
    setError(null);
    try {
      const { evidence: _evidence, dispatchedAt, ...transport } = values;
      await recordDispatchProof({
        ...transport,
        orderId: order.orderId,
        transportMode,
        evidenceReferences,
        dispatchedAt: new Date(dispatchedAt).toISOString(),
        actorId,
      });
    } catch (caught) {
      setError(refusalText(caught));
      setSaving(false);
      return;
    }
    await markDispatched(order);
    onRecorded();
  };

  return (
    <form className="mt-3 space-y-3" onSubmit={(event) => void save(event)}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">
          Sent by
          <select
            className="mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
            value={transportMode}
            onChange={(event) => { setTransportMode(event.target.value as DispatchTransportMode); }}
          >
            {MODES.map((mode) => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
          </select>
        </label>
        {fields.map(({ key, label, value, required, type }) => (
          <label key={key} className="text-sm">
            {required ? label : `${label} (optional)`}
            <Input
              className="mt-1"
              type={type ?? "text"}
              maxLength={1000}
              value={value}
              onChange={(event) => {
                const next = event.target.value;
                setValues((current) => ({ ...current, [key]: next }));
              }}
            />
          </label>
        ))}
      </div>
      <div className="max-w-sm">
        <OrderDocumentField label="Photo of the loaded vehicle or LR" documentClass="packing_proof" orderId={order.orderId} actorId={actorId} value={photo} onChange={setPhoto} />
      </div>
      <p className="text-xs text-muted-foreground">Add a gate pass number or a photo. This can't be changed after it is saved.</p>
      {error ? <p className="text-xs text-destructive" role="alert">{error}</p> : null}
      <Button type="submit" className="min-h-11" disabled={incomplete || saving}>
        {saving ? "Saving…" : "Save departure"}
      </Button>
    </form>
  );
}

/** Lets dispatch staff record the gate exit themselves, since they can't open the Security Gate page. */
export function DispatchProofPanel({ onRecorded }: { onRecorded?: () => void }) {
  const { user, role } = useAuth();
  const [orders, setOrders] = useState<OrderAwaitingDispatchProof[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setOrders(await listOrdersAwaitingDispatchProof());
      setFailed(false);
    } catch (error) {
      console.warn("[DispatchProofPanel] list failed:", error);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const actorId = canRecordDispatchEvidence(role) ? user?.id : undefined;

  return (
    <Card data-dispatch-proof-panel>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Truck className="h-4 w-4" aria-hidden />
          Orders that left the gate
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        <p className="mb-2 text-xs text-muted-foreground">
          Record the departure after the gate has scanned every carton out. This marks the order dispatched.
        </p>
        {failed ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
            The dispatches could not be loaded.
            <Button type="button" size="sm" variant="outline" onClick={() => void load()}>Try again</Button>
          </div>
        ) : orders === null ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : orders.length === 0 ? (
          <p className="text-muted-foreground">No order is waiting for a departure record.</p>
        ) : (
          <ul className="divide-y divide-border">
            {orders.map((order) => (
              <li key={order.orderId} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">Order {order.orderNumber ?? order.orderId}</p>
                  {actorId && order.recorded ? (
                    <Button type="button" className="min-h-11" onClick={() => { void markDispatched(order).then(() => { void load(); onRecorded?.(); }); }}>
                      Mark dispatched
                    </Button>
                  ) : null}
                  {actorId && !order.recorded && openOrderId !== order.orderId ? (
                    <Button type="button" className="min-h-11" onClick={() => { setOpenOrderId(order.orderId); }}>
                      Record departure
                    </Button>
                  ) : null}
                </div>
                {actorId && openOrderId === order.orderId ? (
                  <DispatchForm
                    order={order}
                    actorId={actorId}
                    onRecorded={() => {
                      setOpenOrderId((open) => (open === order.orderId ? null : open));
                      void load();
                      onRecorded?.();
                    }}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
