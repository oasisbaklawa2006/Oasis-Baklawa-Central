import { useCallback, useEffect, useState, type FormEvent } from "react";
import { PackageCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { OrderDocumentField } from "@/components/admin/OrderDocumentField";
import { coreErrorText } from "@/lib/coreErrorText";
import { useAuth } from "@/hooks/useAuth";
import { canRecordDispatchEvidence } from "@/lib/auth/securityGatePolicy";
import {
  listOrdersAwaitingDeliveryProof,
  recordDeliveryProof,
  type OrderAwaitingDeliveryProof,
} from "@/lib/order-authority/financeExitAuthorityClient";

const REFUSALS = new Map([
  ["DELIVERY_PROOF_ALREADY_RECORDED", "Someone has already confirmed this delivery."],
  ["DELIVERY_PROOF_DISPATCH_BINDING_INVALID", "The delivery time is earlier than the dispatch time."],
  ["DELIVERY_PROOF_EVIDENCE_REQUIRED", "Check the delivery time, receiver and proof reference. The time can't be in the future."],
  ["DELIVERY_PROOF_FINAL_INVOICE_REQUIRED", "This order has no issued final invoice. Ask Finance to check it first."],
]);

function refusalText(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message.startsWith("NOT_AUTHORIZED")) return "Only dispatch managers and admins can confirm a delivery.";
  return REFUSALS.get(message) ?? coreErrorText(error, "The delivery was not saved.");
}

function DeliveryForm({
  order,
  actorId,
  onRecorded,
}: {
  order: OrderAwaitingDeliveryProof;
  actorId: string;
  onRecorded: () => void;
}) {
  const [deliveredAt, setDeliveredAt] = useState("");
  const [receivedBy, setReceivedBy] = useState("");
  const [proof, setProof] = useState("");
  const [photo, setPhoto] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const evidenceReferences = [proof.trim(), photo].filter(Boolean);
  const incomplete = !deliveredAt || !receivedBy.trim() || evidenceReferences.length === 0;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (incomplete || saving) return;
    setSaving(true);
    setError(null);
    try {
      const { alreadyRecorded } = await recordDeliveryProof({
        orderId: order.orderId,
        deliveredAt: new Date(deliveredAt).toISOString(),
        receivedBy,
        evidenceReferences,
        actorId,
      });
      toast.success(alreadyRecorded ? "This delivery was already confirmed" : "Delivery confirmed");
      onRecorded();
    } catch (caught) {
      setError(refusalText(caught));
      setSaving(false);
    }
  };

  return (
    <form className="mt-3 space-y-3" onSubmit={(event) => void save(event)}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">
          Delivered on
          <Input className="mt-1" type="datetime-local" value={deliveredAt} onChange={(event) => { setDeliveredAt(event.target.value); }} />
        </label>
        <label className="text-sm">
          Received by
          <Input className="mt-1" maxLength={200} value={receivedBy} onChange={(event) => { setReceivedBy(event.target.value); }} />
        </label>
        <label className="text-sm">
          POD number
          <Input className="mt-1" maxLength={1000} value={proof} onChange={(event) => { setProof(event.target.value); }} />
        </label>
      </div>
      <div className="max-w-sm">
        <OrderDocumentField label="Signed POD or photo" documentClass="packing_proof" orderId={order.orderId} actorId={actorId} value={photo} onChange={setPhoto} />
      </div>
      <p className="text-xs text-muted-foreground">Add a POD number or a photo. This can't be changed after it is saved.</p>
      {error ? <p className="text-xs text-destructive" role="alert">{error}</p> : null}
      <Button type="submit" className="min-h-11" disabled={incomplete || saving}>
        {saving ? "Saving…" : "Confirm delivery"}
      </Button>
    </form>
  );
}

/** Lists dispatched orders without proof of delivery, so dispatch staff can record it. A new `refreshKey` reloads it. */
export function DeliveryProofPanel({ refreshKey = 0 }: { refreshKey?: number }) {
  const { user, role } = useAuth();
  const [orders, setOrders] = useState<OrderAwaitingDeliveryProof[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setOrders(await listOrdersAwaitingDeliveryProof());
      setFailed(false);
    } catch (error) {
      console.warn("[DeliveryProofPanel] list failed:", error);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const actorId = canRecordDispatchEvidence(role) ? user?.id : undefined;

  return (
    <Card data-delivery-proof-panel>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <PackageCheck className="h-4 w-4" aria-hidden />
          Deliveries to confirm
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {failed ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
            The deliveries could not be loaded.
            <Button type="button" size="sm" variant="outline" onClick={() => void load()}>Try again</Button>
          </div>
        ) : orders === null ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : orders.length === 0 ? (
          <p className="text-muted-foreground">No dispatched orders are waiting for proof of delivery.</p>
        ) : (
          <ul className="divide-y divide-border">
            {orders.map((order) => (
              <li key={order.orderId} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">Order {order.orderNumber ?? order.orderId}</p>
                    <p className="text-xs text-muted-foreground">
                      Dispatched {new Date(order.dispatchedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                      {order.transporter ? ` with ${order.transporter}` : ""}
                      {order.lrAwbBilty ? ` (${order.lrAwbBilty})` : ""}
                    </p>
                  </div>
                  {actorId && openOrderId !== order.orderId ? (
                    <Button type="button" className="min-h-11" onClick={() => { setOpenOrderId(order.orderId); }}>
                      Record delivery
                    </Button>
                  ) : null}
                </div>
                {actorId && openOrderId === order.orderId ? (
                  <DeliveryForm
                    order={order}
                    actorId={actorId}
                    onRecorded={() => {
                      setOpenOrderId((open) => (open === order.orderId ? null : open));
                      void load();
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
