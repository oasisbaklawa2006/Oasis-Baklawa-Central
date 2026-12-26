import { useCallback, useEffect, useState } from "react";
import { Loader2, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  handOverToDispatch,
  loadOpenConsignments,
  quantityToHandOver,
  type OpenConsignment,
} from "@/lib/dispatch-handoff/dispatchHandoffClient";

const formatQty = (value: number) => Number(value).toLocaleString("en-IN", { maximumFractionDigits: 3 });

/** Ready Goods: shipments that Dispatch has opened and is waiting to receive goods for. */
export function HandToDispatchPanel({ batchByOrderItem, onHandedOver, className = "" }: {
  batchByOrderItem: Record<string, string | null>;
  onHandedOver: () => void;
  className?: string;
}) {
  const [consignments, setConsignments] = useState<OpenConsignment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setConsignments(await loadOpenConsignments());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the shipments.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const waiting = consignments
    .map((consignment) => ({
      consignment,
      lines: consignment.lines
        .map((line) => ({ line, quantity: quantityToHandOver(consignment, line) }))
        .filter(({ quantity }) => quantity > 0.0001),
    }))
    .filter(({ lines }) => lines.length > 0);

  const handOver = async (consignment: OpenConsignment) => {
    setActing(consignment.id);
    try {
      await handOverToDispatch(consignment, batchByOrderItem);
      toast.success("Handed to Dispatch. They confirm when they have counted it.");
      onHandedOver();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not hand the goods to Dispatch.");
    } finally {
      await load();
      setActing(null);
    }
  };

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (waiting.length === 0) return null;
  return (
    <section className={className} data-testid="hand-to-dispatch">
      <h2 className="flex items-center gap-2 text-lg font-semibold" style={{ fontFamily: "inherit" }}>
        <Truck className="h-5 w-5" aria-hidden />Dispatch is waiting for these
      </h2>
      <ul className="mt-3 divide-y divide-[#E3DCCB]">
        {waiting.map(({ consignment, lines }) => (
          <li key={consignment.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 text-sm">
              <p className="font-semibold">{consignment.order?.company?.business_name ?? "Customer"} · {consignment.consignment_number}</p>
              <p className="mt-1 text-[#6B6358]">
                {lines.map(({ line, quantity }) => `${line.product?.name ?? line.product_code} × ${formatQty(quantity)}`).join(", ")}
              </p>
            </div>
            <Button className="min-h-11 shrink-0" disabled={acting !== null} onClick={() => void handOver(consignment)}>
              {acting === consignment.id ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Working" /> : "Hand to Dispatch"}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
