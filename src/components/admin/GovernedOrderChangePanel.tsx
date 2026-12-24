import { useCallback, useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { normalizeRole } from "@/lib/roleNormalization";
import {
  buildOrderChangeCorrelationId,
  buildOrderChangeDecisionIdentity,
  buildOrderChangeIdempotencyKey,
  getOrderAmendmentFacts,
  requestOrderAmendment,
  requestOrderCancellation,
  requestOrderSubstitution,
} from "@/lib/order-authority/orderAmendmentAuthorityClient";
import type { OrderAmendmentFacts, OrderChangeAction } from "@/lib/order-authority/orderAmendmentAuthorityTypes";
import { ProductPicker, type PickedProduct } from "./ProductPicker";

export type GovernedOrderChangePanelProps = {
  orderId: string;
  orderNumber?: string | null;
  /** Called after Core has saved a change, so the order can be read again. */
  onChanged?: () => void;
};

type OrderLine = { id: string; quantity: number; product: { name: string } | null };

const CHANGES: { key: OrderChangeAction; label: string; saved: string }[] = [
  { key: "amend", label: "Change quantity or remove a line", saved: "Order changed" },
  { key: "substitute", label: "Replace a product", saved: "Product replaced" },
  { key: "cancel", label: "Cancel the order", saved: "Order cancelled" },
];

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "The order could not be changed.");

function positiveQuantity(value: string): number {
  const quantity = Number(value);
  if (value.trim() === "" || !Number.isFinite(quantity) || quantity <= 0) throw new Error("Enter a quantity above zero.");
  return quantity;
}

/** Point 75: change, replace or cancel an order that the factory has not started. Core checks and records every change. */
export function GovernedOrderChangePanel({ orderId, orderNumber, onChanged }: GovernedOrderChangePanelProps) {
  const { user, role } = useAuth();
  const id = useId();
  const [facts, setFacts] = useState<OrderAmendmentFacts | null>(null);
  const [lines, setLines] = useState<OrderLine[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [action, setAction] = useState<OrderChangeAction | null>(null);
  const [lineId, setLineId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [removeLine, setRemoveLine] = useState(false);
  const [replacement, setReplacement] = useState<PickedProduct | null>(null);
  const [customerApproval, setCustomerApproval] = useState("");
  const [reason, setReason] = useState("");
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [nextFacts, items] = await Promise.all([
        getOrderAmendmentFacts(orderId),
        supabase.from("order_items").select("id, quantity, product:products(name)").eq("order_id", orderId),
      ]);
      if (items.error) throw new Error("The order lines could not be read.");
      setFacts(nextFacts);
      setLines(items.data as OrderLine[]);
    } catch (error) {
      setFacts(null);
      setLoadError(messageOf(error));
    }
  }, [orderId]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = (next: OrderChangeAction) => {
    setAction(next);
    setSaveError(null);
    setConfirmingCancel(false);
  };

  const submit = async (current: OrderAmendmentFacts, change: OrderChangeAction) => {
    setSaving(true);
    setSaveError(null);
    try {
      if (!user) throw new Error("Sign in again to change this order.");
      const line = lines.find((candidate) => candidate.id === lineId);
      if (change !== "cancel" && !line) throw new Error("Choose the order line.");
      const removing = change === "amend" && removeLine;
      const newQuantity = change === "cancel" || removing ? null : positiveQuantity(quantity);
      if (change === "substitute" && !replacement) throw new Error("Choose the new product.");
      const trimmedReason = reason.trim();
      const identity = buildOrderChangeDecisionIdentity({
        orderId,
        action: change,
        commercialVersionId: current.commercialVersionId,
        expectedStatus: current.orderStatus,
        // Two people may give the same reason; each needs a key of their own.
        actor: user.id,
        lineId: change === "cancel" ? null : lineId,
        quantity: removing ? "remove" : newQuantity,
        replacement: change === "substitute" ? replacement?.id : null,
        customerApproval: change === "substitute" ? customerApproval.trim() : null,
        reason: trimmedReason,
      });
      const base = {
        orderId,
        commercialVersionId: current.commercialVersionId,
        expectedOrderStatus: current.orderStatus,
        reason: trimmedReason,
        evidenceReference: `central-order-trace:${orderId}:${current.commercialVersionId ?? "no-version"}`,
        sourceChannel: "CENTRAL",
        sourceReference: `order-trace:${orderNumber ?? orderId}`,
        correlationId: await buildOrderChangeCorrelationId(change, identity),
        idempotencyKey: await buildOrderChangeIdempotencyKey(change, identity),
        actorId: user.id,
      };
      let waiting = false;
      if (change === "cancel") {
        waiting = (await requestOrderCancellation(base)).pendingApproval === true;
      } else if (change === "substitute") {
        await requestOrderSubstitution({
          ...base,
          orderItemId: lineId,
          replacementProductId: replacement?.id ?? "",
          newQuantity: newQuantity ?? 0,
          customerApprovalReference: customerApproval.trim(),
        });
      } else {
        await requestOrderAmendment({ ...base, lineChanges: [{ orderItemId: lineId, newQuantity, remove: removing }] });
      }
      toast.success(waiting ? "Cancellation requested. A second admin must confirm it." : CHANGES.find(({ key }) => key === change)?.saved);
      setAction(null);
      setReason("");
      setLineId("");
      setQuantity("");
      setRemoveLine(false);
      setReplacement(null);
      setCustomerApproval("");
      setConfirmingCancel(false);
      if (onChanged && !waiting) onChanged();
      else await load();
    } catch (error) {
      setSaveError(messageOf(error));
    } finally {
      setSaving(false);
    }
  };

  const request = facts?.cancellationRequest ?? null;
  const askedByMe = request !== null && request.requestedBy === user?.id;
  // Core lets only an admin or super admin confirm, and never the person who asked.
  const canConfirm = !askedByMe && ["ADMIN", "SUPER_ADMIN"].includes(normalizeRole(role) ?? "");
  const allowed = new Set<OrderChangeAction>();
  if (facts?.amendmentAllowed) allowed.add("amend");
  if (facts?.substitutionAllowed) allowed.add("substitute");
  if (facts?.cancellationAllowed && (!request || canConfirm)) allowed.add("cancel");
  const noneAllowed = allowed.size === 0;

  return (
    <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-3" data-point="75" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`} className="text-sm font-semibold">Change this order</h3>
      {loadError && (
        <div className="space-y-2">
          <p role="alert" className="text-xs text-destructive">{loadError}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()}>Try again</Button>
        </div>
      )}
      {!facts && !loadError && <p role="status" className="text-xs text-muted-foreground">Checking what can be changed…</p>}
      {facts && facts.blockers.length > 0 && (
        <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
          {facts.blockers.map((blocker) => <li key={blocker.code ?? blocker.message}>{blocker.message ?? blocker.code}</li>)}
        </ul>
      )}
      {facts && facts.blockers.length === 0 && noneAllowed && (
        <p className="text-xs text-muted-foreground">Your role can view this order but not change it.</p>
      )}
      {request && (
        <p className="rounded-md bg-muted p-2 text-xs">
          {askedByMe ? "You asked" : `${request.requestedByName ?? "A colleague"} asked`} to cancel this order: {request.reason}.{" "}
          {canConfirm ? "Cancel the order to confirm it." : "An admin other than the person who asked must confirm it."}
        </p>
      )}
      {facts && !noneAllowed && (
        <div className="flex flex-wrap gap-2">
          {CHANGES.filter(({ key }) => allowed.has(key)).map(({ key, label }) => (
            <Button key={key} type="button" size="sm" variant={action === key ? "default" : "outline"} aria-pressed={action === key}
              disabled={saving} onClick={() => { open(key); }}>{label}</Button>
          ))}
        </div>
      )}
      {facts && action && allowed.has(action) && (
        <form className="space-y-3 border-t border-border pt-3" onSubmit={(event) => { event.preventDefault(); void submit(facts, action); }}>
          {action !== "cancel" && (
            <div className="space-y-1">
              <label htmlFor={`${id}-line`} className="text-xs font-medium">Order line</label>
              <select id={`${id}-line`} className="min-h-10 w-full rounded-md border border-input bg-background px-2 text-sm" value={lineId}
                disabled={saving} onChange={(event) => { setLineId(event.target.value); }}>
                <option value="">Choose a line</option>
                {lines.map((line) => (
                  <option key={line.id} value={line.id}>{line.product?.name ?? "Unnamed product"}, {line.quantity} ordered</option>
                ))}
              </select>
            </div>
          )}
          {action === "substitute" && (
            <>
              <ProductPicker label="New product" picked={replacement} onPick={setReplacement} disabled={saving} />
              <div className="space-y-1">
                <label htmlFor={`${id}-approval`} className="text-xs font-medium">How the customer agreed</label>
                <Input id={`${id}-approval`} placeholder="For example, phone call with the buyer on 24 Dec" maxLength={500}
                  value={customerApproval} disabled={saving} onChange={(event) => { setCustomerApproval(event.target.value); }} />
              </div>
            </>
          )}
          {action === "amend" && (
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={removeLine} disabled={saving} onChange={(event) => { setRemoveLine(event.target.checked); }} />
              Remove this line from the order
            </label>
          )}
          {(action === "substitute" || (action === "amend" && !removeLine)) && (
            <div className="space-y-1">
              <label htmlFor={`${id}-quantity`} className="text-xs font-medium">New quantity</label>
              <Input id={`${id}-quantity`} type="number" inputMode="decimal" min="0" step="any" className="max-w-40" value={quantity}
                disabled={saving} onChange={(event) => { setQuantity(event.target.value); }} />
            </div>
          )}
          <div className="space-y-1">
            <label htmlFor={`${id}-reason`} className="text-xs font-medium">Reason</label>
            <Textarea id={`${id}-reason`} maxLength={1000} value={reason} disabled={saving} onChange={(event) => { setReason(event.target.value); }} />
          </div>
          {saveError && <p role="alert" className="text-xs text-destructive">{saveError}</p>}
          {action === "cancel" && !confirmingCancel ? (
            <Button type="button" size="sm" variant="destructive" disabled={reason.trim().length < 3} onClick={() => { setConfirmingCancel(true); }}>
              Cancel this order
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {action === "cancel" && (
                <p className="w-full text-xs">
                  {request
                    ? `Cancel order ${orderNumber ?? ""} for good? It cannot be reopened.`
                    : `Ask to cancel order ${orderNumber ?? ""}? It stays open until a second admin confirms.`}
                </p>
              )}
              <Button type="submit" size="sm" variant={action === "cancel" ? "destructive" : "default"} disabled={saving || reason.trim().length < 3}>
                {saving ? "Saving…" : action !== "cancel" ? "Save change" : request ? "Yes, cancel the order" : "Yes, request cancellation"}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => { setAction(null); }}>Keep as it is</Button>
            </div>
          )}
        </form>
      )}
    </section>
  );
}
