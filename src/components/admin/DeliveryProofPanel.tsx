import { useCallback, useEffect, useState, type FormEvent } from "react";
import { PackageCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { isDispatchRole } from "@/lib/auth/securityGatePolicy";
import {
  listOrdersAwaitingDeliveryProof,
  recordDeliveryProof,
  type OrderAwaitingDeliveryProof,
} from "@/lib/order-authority/financeExitAuthorityClient";

const REFUSALS: Record<string, string> = {
  DELIVERY_PROOF_ALREADY_RECORDED: "Someone has already confirmed this delivery.",
  DELIVERY_PROOF_DISPATCH_BINDING_INVALID: "The delivery time is earlier than the dispatch time.",
  DELIVERY_PROOF_EVIDENCE_REQUIRED: "Check the delivery time, receiver and proof reference. The time can't be in the future.",
  DELIVERY_PROOF_FINAL_INVOICE_REQUIRED: "This order has no issued final invoice. Ask Finance to check it first.",
};

function refusalText(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message.startsWith("NOT_AUTHORIZED")) return "Only dispatch managers and admins can confirm a delivery.";
  return REFUSALS[message] ?? (message || "The delivery was not saved.");
}

function canConfirmDelivery(role: string | null | undefined): boolean {
  return isDispatchRole(role) || ["ADMIN", "SUPER_ADMIN", "OWNER"].includes(role?.trim().toUpperCase() ?? "");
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const evidenceReferences = proof.split(",").map((item) => item.trim()).filter(Boolean);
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
        <label className="text-xs">
          Delivered on
          <Input className="mt-1" type="datetime-local" value={deliveredAt} onChange={(event) => { setDeliveredAt(event.target.value); }} />
        </label>
        <label className="text-xs">
          Received by
          <Input className="mt-1" maxLength={200} value={receivedBy} onChange={(event) => { setReceivedBy(event.target.value); }} />
        </label>
        <label className="text-xs">
          Proof reference (POD number or photo link)
          <Input className="mt-1" maxLength={1000} value={proof} onChange={(event) => { setProof(event.target.value); }} />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">This can't be changed after it is saved.</p>
      {error ? <p className="text-xs text-destructive" role="alert">{error}</p> : null}
      <Button type="submit" size="sm" disabled={incomplete || saving}>
        {saving ? "Saving…" : "Confirm delivery"}
      </Button>
    </form>
  );
}

/** Lists dispatched orders without proof of delivery, so dispatch staff can record it. */
export function DeliveryProofPanel() {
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
  }, [load]);

  const actorId = canConfirmDelivery(role) ? user?.id : undefined;

  return (
    <Card data-delivery-proof-panel>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm">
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
                      Dispatched {new Date(order.dispatchedAt).toLocaleString()}
                      {order.transporter ? ` with ${order.transporter}` : ""}
                      {order.lrAwbBilty ? ` (${order.lrAwbBilty})` : ""}
                    </p>
                  </div>
                  {actorId && openOrderId !== order.orderId ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => { setOpenOrderId(order.orderId); }}>
                      Record delivery
                    </Button>
                  ) : null}
                </div>
                {actorId && openOrderId === order.orderId ? (
                  <DeliveryForm
                    order={order}
                    actorId={actorId}
                    onRecorded={() => {
                      setOpenOrderId(null);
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
