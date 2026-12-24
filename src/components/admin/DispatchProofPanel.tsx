import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
  return REFUSALS.get(message) ?? (message || "The dispatch was not saved.");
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
    { key: "evidence", label: "Proof reference (gate pass number or photo link)", value: values.evidence, required: true },
    { key: "dispatchedAt", label: "Left the gate on", value: values.dispatchedAt, required: true, type: "datetime-local" },
  ];
  const evidenceReferences = values.evidence.split(",").map((item) => item.trim()).filter(Boolean);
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
      toast.success("Dispatch recorded");
      onRecorded();
    } catch (caught) {
      setError(refusalText(caught));
      setSaving(false);
    }
  };

  return (
    <form className="mt-3 space-y-3" onSubmit={(event) => void save(event)}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs">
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
          <label key={key} className="text-xs">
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
      <p className="text-xs text-muted-foreground">This can't be changed after it is saved.</p>
      {error ? <p className="text-xs text-destructive" role="alert">{error}</p> : null}
      <Button type="submit" size="sm" disabled={incomplete || saving}>
        {saving ? "Saving…" : "Save dispatch"}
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
        <CardTitle className="flex items-center gap-2 text-sm">
          <Truck className="h-4 w-4" aria-hidden />
          Dispatches to record
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        <p className="mb-2 text-xs text-muted-foreground">
          Record a dispatch after Security has released every carton. An order needs this before it can be marked dispatched.
        </p>
        {failed ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
            The dispatches could not be loaded.
            <Button type="button" size="sm" variant="outline" onClick={() => void load()}>Try again</Button>
          </div>
        ) : orders === null ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : orders.length === 0 ? (
          <p className="text-muted-foreground">No cleared orders are waiting for a dispatch record.</p>
        ) : (
          <ul className="divide-y divide-border">
            {orders.map((order) => (
              <li key={order.orderId} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">Order {order.orderNumber ?? order.orderId}</p>
                  {actorId && openOrderId !== order.orderId ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => { setOpenOrderId(order.orderId); }}>
                      Record dispatch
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
