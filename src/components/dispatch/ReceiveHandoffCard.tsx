import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  receiveHandoff,
  type Handoff,
  type OpenConsignment,
} from "@/lib/dispatch-handoff/dispatchHandoffClient";

/** Dispatch counts the goods Ready Goods handed over. The counts start at what was declared. */
export function ReceiveHandoffCard({ consignment, handoff, onReceived }: {
  consignment: OpenConsignment;
  handoff: Handoff;
  onReceived: () => Promise<unknown>;
}) {
  const [received, setReceived] = useState<Record<string, string>>({});
  const [rejected, setRejected] = useState<Record<string, string>>({});
  const [working, setWorking] = useState(false);

  const submit = async () => {
    const counts = handoff.lines.map((line) => ({
      line,
      received: Number(received[line.id] ?? line.declared_qty),
      rejected: Number(rejected[line.id] ?? 0),
    }));
    const wrong = counts.find(({ line, received: got, rejected: refused }) =>
      !Number.isFinite(got) || !Number.isFinite(refused) || got < 0 || refused < 0 || refused > got || got > Number(line.declared_qty));
    if (wrong) {
      toast.error(`Check the count for ${wrong.line.product_code}: received can't be more than ${wrong.line.declared_qty}, and damaged can't be more than received.`);
      return;
    }
    setWorking(true);
    try {
      await receiveHandoff(consignment, handoff, counts.map(({ line, received: got, rejected: refused }) => ({
        order_item_id: line.order_item_id, received: got, rejected: refused,
      })));
      toast.success("Goods received. You can pack them into cartons now.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not receive the goods.");
    } finally {
      await onReceived().catch(() => {});
      setWorking(false);
    }
  };

  const nameOf = (orderItemId: string, code: string) =>
    consignment.lines.find((line) => line.order_item_id === orderItemId)?.product?.name ?? code;

  return (
    <div className="rounded-lg border p-3" data-testid="receive-handoff">
      <p className="text-sm font-semibold">Count the goods from Ready Goods</p>
      <ul className="mt-2 space-y-3">
        {handoff.lines.map((line) => (
          <li key={line.id} className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 text-sm">
              <p className="font-medium">{nameOf(line.order_item_id, line.product_code)}</p>
              <p className="text-xs text-muted-foreground">{line.declared_qty} sent{line.batch_lot ? ` · batch ${line.batch_lot}` : ""}</p>
            </div>
            <div className="flex gap-2">
              <label className="text-xs text-muted-foreground">Received
                <Input type="number" inputMode="decimal" min="0" max={line.declared_qty} className="mt-1 h-11 w-24"
                  value={received[line.id] ?? String(line.declared_qty)}
                  onChange={(event) => { setReceived((current) => ({ ...current, [line.id]: event.target.value })); }} />
              </label>
              <label className="text-xs text-muted-foreground">Damaged
                <Input type="number" inputMode="decimal" min="0" className="mt-1 h-11 w-24"
                  value={rejected[line.id] ?? "0"}
                  onChange={(event) => { setRejected((current) => ({ ...current, [line.id]: event.target.value })); }} />
              </label>
            </div>
          </li>
        ))}
      </ul>
      <Button type="button" className="mt-3 min-h-11 w-full sm:w-auto" disabled={working} onClick={() => void submit()}>
        {working ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Working" /> : "Confirm goods received"}
      </Button>
    </div>
  );
}
