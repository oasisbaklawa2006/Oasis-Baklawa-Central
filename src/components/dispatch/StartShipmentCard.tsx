import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useTextByKey } from "@/hooks/useTextByKey";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { coreErrorText } from "@/lib/coreErrorText";
import { dispatchDb, dispatchGovernedRpc } from "@/lib/dispatchGovernedRpc";

const DISPATCH_MODES = [
  ["road_transporter", "Road transporter"],
  ["courier", "Courier"],
  ["air", "Air"],
  ["train", "Train"],
  ["direct_special_delivery", "Our own vehicle"],
  ["customer_pickup", "Customer collects"],
  ["approved_special", "Special, approved"],
] as const;

/** Orders a shipment can be started for: made or being made, and not yet sent. */
const SHIPPABLE_STATUSES = ["in_production", "manufacturing", "assembled", "packing", "partial_ready", "packed_ready", "awaiting_final_payment", "cleared_for_dispatch"];

interface ShippableOrder {
  id: string;
  order_number: string | null;
  company_id: string | null;
  company: { business_name: string } | null;
  order_items: { id: string; quantity: number; actual_packed_qty: number | null; product: { name: string } | null }[] | null;
  consignments: { status: string; lines: { order_item_id: string; selected_qty: number }[] }[] | null;
}

interface CreatedConsignment { id: string; consignment_number: string }

/** Starts a shipment for an order: pick the order, check the quantities, go. */
export function StartShipmentCard({ initialOrderId, onCreated }: {
  initialOrderId: string | null;
  onCreated: (consignmentId: string) => Promise<unknown>;
}) {
  const [orders, setOrders] = useState<ShippableOrder[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [orderId, setOrderId] = useState(initialOrderId ?? "");
  const [mode, setMode] = useState<string>(DISPATCH_MODES[0][0]);
  const quantities = useTextByKey();
  const [creating, setCreating] = useState(false);
  const [correlationId, setCorrelationId] = useState(() => crypto.randomUUID());

  const load = useCallback(async () => {
    const { data, error: loadError } = await dispatchDb
      .from<ShippableOrder>("orders")
      .select(
        "id, order_number, company_id, company:companies(business_name), order_items(id, quantity, actual_packed_qty, product:products(name)), " +
          "consignments:b2b_dispatch_consignments(status, lines:b2b_dispatch_consignment_lines(order_item_id, selected_qty))",
      )
      .in("status", SHIPPABLE_STATUSES)
      .order("created_at", { ascending: false })
      .limit(200);
    if (loadError) setError(coreErrorText(loadError, "Could not load the orders."));
    else {
      setOrders(data ?? []);
      setError(null);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  /** Per order, what no other live shipment has taken yet. */
  const open = useMemo(() => orders
    .filter((order) => order.company_id)
    .map((order) => ({
      order,
      lines: (order.order_items ?? []).map((item) => {
        const taken = (order.consignments ?? [])
          .filter((consignment) => consignment.status !== "cancelled")
          .flatMap((consignment) => consignment.lines)
          .filter((line) => line.order_item_id === item.id)
          .reduce((total, line) => total + Number(line.selected_qty), 0);
        return { item, left: Math.max(Number(item.quantity) - taken, 0) };
      }).filter(({ left }) => left > 0),
    }))
    .filter(({ lines }) => lines.length > 0), [orders]);

  const selected = open.find(({ order }) => order.id === orderId) ?? null;

  const create = async () => {
    if (!selected) {
      toast.error("Choose an order first.");
      return;
    }
    const lines = selected.lines.map(({ item, left }) => ({ item, left, quantity: Number(quantities.get(item.id, String(left))) }));
    const wrong = lines.find(({ quantity, left }) => !Number.isFinite(quantity) || quantity < 0 || quantity > left);
    if (wrong) {
      toast.error(`${wrong.item.product?.name ?? "Item"}: enter 0 to ${wrong.left}.`);
      return;
    }
    const chosen = lines.filter(({ quantity }) => quantity > 0);
    if (chosen.length === 0) {
      toast.error("Enter a quantity for at least one item.");
      return;
    }
    setCreating(true);
    try {
      const { data, error: rpcError } = await dispatchGovernedRpc.rpc<CreatedConsignment>("create_b2b_dispatch_consignment", {
        p_order_id: selected.order.id,
        p_dispatch_mode: mode,
        p_lines: chosen.map(({ item, quantity }) => ({ order_item_id: item.id, selected_qty: quantity })),
        p_correlation_id: correlationId,
      });
      if (rpcError) throw new Error(coreErrorText(rpcError, "Could not start the shipment."));
      toast.success(`Shipment ${data?.consignment_number ?? ""} started. Ready Goods can hand over the goods.`);
      setCorrelationId(crypto.randomUUID());
      quantities.clear();
      setOrderId("");
      await Promise.all([load(), onCreated(data?.id ?? "")]);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not start the shipment.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Start a shipment</CardTitle>
        <CardDescription>Send all of an order, or lower the quantities to send part of it.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        {error ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
        {!error && open.length === 0 ? (
          <p className="text-sm text-muted-foreground sm:col-span-2">No order is waiting for a shipment.</p>
        ) : (
          <>
            <div className="space-y-1">
              <Label htmlFor="shipment-order">Order</Label>
              <Select value={selected ? orderId : ""} onValueChange={(value) => { setOrderId(value); quantities.clear(); }}>
                <SelectTrigger id="shipment-order" className="h-11"><SelectValue placeholder="Choose an order" /></SelectTrigger>
                <SelectContent>
                  {open.map(({ order }) => (
                    <SelectItem key={order.id} value={order.id}>
                      {order.order_number ?? order.id.slice(0, 8)} · {order.company?.business_name ?? "Customer"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="shipment-mode">How it travels</Label>
              <Select value={mode} onValueChange={setMode}>
                <SelectTrigger id="shipment-mode" className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {DISPATCH_MODES.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {selected ? (
              <ul className="space-y-2 sm:col-span-2">
                {selected.lines.map(({ item, left }) => (
                  <li key={item.id} className="flex items-center justify-between gap-3">
                    <label htmlFor={`shipment-qty-${item.id}`} className="min-w-0 text-sm">
                      <span className="block break-words font-medium">{item.product?.name ?? "Item"}</span>
                      <span className="text-xs text-muted-foreground">{left} left to send · {Number(item.actual_packed_qty ?? 0)} packed</span>
                    </label>
                    <Input
                      id={`shipment-qty-${item.id}`}
                      type="number"
                      inputMode="decimal"
                      min="0"
                      max={left}
                      className="h-11 w-24 shrink-0"
                      value={quantities.get(item.id, String(left))}
                      onChange={(event) => { quantities.set(item.id, event.target.value); }}
                    />
                  </li>
                ))}
              </ul>
            ) : null}
            <Button type="button" className="min-h-11 sm:col-span-2" disabled={creating || !selected} onClick={() => void create()}>
              {creating ? "Starting…" : "Start shipment"}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
