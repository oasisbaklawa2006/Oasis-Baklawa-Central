import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { defaultCoreRpcClient } from "@/lib/core-contracts/coreRpc";
import {
  applyOrderHold,
  decideHold,
  openFinanceHolds,
  releaseHold,
  SECOND_APPROVAL_THRESHOLD,
  type FinanceHold,
} from "@/lib/core-contracts/financeHoldContract";
import { normalizeRole } from "@/lib/roleNormalization";

const PAGE = 1000;
const rupees = (value: number | null) => (value === null ? "no amount" : `₹${value.toLocaleString("en-IN")}`);
const messageOf = (error: unknown) => (error instanceof Error ? error.message : "The change could not be confirmed.");

interface HoldRow extends FinanceHold {
  orderNumber: string | null;
}

/** Every hold and everything that settles one, page by page: an old hold must not drop out behind newer records. */
function readHoldEvents(from: number) {
  return supabase
    .from("finance_control_events")
    .select("id, order_id, control_kind, decision, amount, reason, actor_id, prior_event_id, created_at")
    .in("control_kind", ["HOLD", "RELEASE", "REVERSAL", "SECOND_APPROVAL"])
    .order("created_at", { ascending: false })
    .order("id")
    .range(from, from + PAGE - 1);
}

type HoldEvent = NonNullable<Awaited<ReturnType<typeof readHoldEvents>>["data"]>[number];

function loadHoldEvents(from = 0, earlier: HoldEvent[] = []): PromiseLike<HoldEvent[]> {
  return readHoldEvents(from).then(({ data, error }) => {
    if (error) throw new Error("Finance holds could not be read. Try again.");
    const rows = [...earlier, ...data];
    return data.length < PAGE ? rows : loadHoldEvents(from + PAGE, rows);
  });
}

async function loadHolds(): Promise<HoldRow[]> {
  const open = openFinanceHolds(await loadHoldEvents());
  const orderIds = [...new Set(open.map((hold) => hold.orderId).filter((value) => value !== null))];
  const numbers = new Map<string, string | null>();
  if (orderIds.length > 0) {
    const orders = await supabase.from("orders").select("id, order_number").in("id", orderIds);
    if (orders.error) throw new Error("The held orders could not be read. Try again.");
    orders.data.forEach((order) => numbers.set(order.id, order.order_number));
  }
  return open.map((hold) => ({ ...hold, orderNumber: hold.orderId ? numbers.get(hold.orderId) ?? null : null }));
}

async function findOrder(orderNumber: string) {
  const { data, error } = await supabase.from("orders").select("id, company_id").eq("order_number", orderNumber).maybeSingle();
  if (error) throw new Error("The order could not be looked up. Try again.");
  if (!data?.company_id) throw new Error("No customer order has that number.");
  return { orderId: data.id, companyId: data.company_id };
}

/** Holds that stop an order's dispatch until finance releases them. Core checks the role, the authenticator and the second person. */
export default function FinanceHoldsPanel() {
  const { user, role } = useAuth();
  const id = useId();
  const [holds, setHolds] = useState<HoldRow[] | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [orderNumber, setOrderNumber] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  // One key per exact request, kept until it succeeds, so a retry after a lost answer is not recorded twice.
  const keys = useRef(new Map<string, string>());
  // Only the newest read may update the list: an older answer could bring back a released hold.
  const latestRead = useRef(0);

  const reload = useCallback(async () => {
    const read = ++latestRead.current;
    try {
      const next = await loadHolds();
      if (read !== latestRead.current) return;
      setHolds(next);
      setReadError(null);
    } catch (failure) {
      if (read === latestRead.current) setReadError(messageOf(failure));
    }
  }, []);

  useEffect(() => {
    void reload();
    supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(
      ({ data }) => { setVerified(data?.currentLevel === "aal2"); },
      () => { setVerified(false); },
    );
  }, [reload]);

  const run = async (request: string, work: (key: string) => Promise<string>, saved: (decision: string) => string) => {
    const key = keys.current.get(request) ?? `central:hold:${crypto.randomUUID()}`;
    keys.current.set(request, key);
    setBusy(true);
    setError(null);
    try {
      const decision = await work(key);
      keys.current = new Map([...keys.current].filter(([sent]) => sent !== request));
      toast.success(saved(decision));
      await reload();
      return true;
    } catch (failure) {
      setError(messageOf(failure));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const place = async (event: FormEvent) => {
    event.preventDefault();
    const number = orderNumber.trim();
    const value = Number(amount);
    const done = await run(
      ["place", number, amount, reason.trim()].join("|"),
      async (key) => {
        if (amount.trim() === "" || !Number.isFinite(value) || value < 0) throw new Error("Enter the amount the hold is about.");
        const order = await findOrder(number);
        return applyOrderHold(defaultCoreRpcClient(), { ...order, amount: value, reason, key });
      },
      (decision) => (decision === "PENDING" ? "Hold requested. A second person must approve it before it takes effect." : "Hold placed"),
    );
    if (done) {
      setOrderNumber("");
      setAmount("");
      setReason("");
    }
  };

  const canWrite = verified === true;

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-4" aria-labelledby={`${id}-heading`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id={`${id}-heading`} className="text-base font-semibold">Order holds</h2>
          <p className="text-xs text-muted-foreground">
            A held order cannot be dispatched. Holds of {rupees(SECOND_APPROVAL_THRESHOLD)} or more start only after a second person approves them.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void reload()}>Reload holds</Button>
      </div>

      {verified === false && (
        <p className="rounded-md bg-muted p-3 text-sm">
          Placing or releasing a hold needs an authenticator code.{" "}
          {normalizeRole(role) === "SUPER_ADMIN"
            ? <Link to="/security/mfa" className="font-medium underline">Verify authenticator</Link>
            : "Authenticator setup is limited to super-admin accounts, so ask one of them."}
        </p>
      )}
      {readError && <p role="alert" className="text-sm text-destructive">{readError}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!holds && !readError && <p role="status" className="text-sm text-muted-foreground">Loading holds…</p>}
      {holds?.length === 0 && <p className="text-sm text-muted-foreground">No order is on hold.</p>}
      <ul className="divide-y divide-border">
        {holds?.map((hold) => (
          <HoldItem key={hold.id} hold={hold} own={hold.requestedBy === user?.id} disabled={busy || !canWrite} run={run} />
        ))}
      </ul>

      {canWrite && (
        <form onSubmit={(event) => void place(event)} className="space-y-3 border-t border-border pt-4">
          <h3 className="text-sm font-semibold">Hold an order</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium">Order number
              <Input className="mt-1 font-normal" value={orderNumber} disabled={busy} onChange={(event) => { setOrderNumber(event.target.value); }} />
            </label>
            <label className="text-xs font-medium">Amount (₹)
              <Input className="mt-1 font-normal" type="number" min="0" step="any" value={amount} disabled={busy} onChange={(event) => { setAmount(event.target.value); }} />
            </label>
            <label className="text-xs font-medium">Reason
              <Input className="mt-1 font-normal" maxLength={1000} value={reason} disabled={busy} onChange={(event) => { setReason(event.target.value); }} />
            </label>
          </div>
          <Button type="submit" size="sm" disabled={busy || orderNumber.trim() === "" || reason.trim().length < 5}>Place hold</Button>
        </form>
      )}
    </section>
  );
}

interface HoldItemProps {
  hold: HoldRow;
  own: boolean;
  disabled: boolean;
  run: (request: string, work: (key: string) => Promise<string>, saved: (decision: string) => string) => Promise<boolean>;
}

function HoldItem({ hold, own, disabled, run }: HoldItemProps) {
  const [reason, setReason] = useState("");
  const name = hold.orderNumber ?? (hold.orderId ? hold.orderId.slice(0, 8).toUpperCase() : "Customer-wide hold");
  const blocked = disabled || reason.trim().length < 5;

  const decide = (approve: boolean) => void run(
    ["decide", hold.id, approve, reason.trim()].join("|"),
    (key) => decideHold(defaultCoreRpcClient(), { holdId: hold.id, approve, reason, key }),
    () => (approve ? "Hold approved and in force" : "Hold request rejected"),
  );
  const release = () => void run(
    ["release", hold.id, reason.trim()].join("|"),
    (key) => releaseHold(defaultCoreRpcClient(), { holdId: hold.id, reason, key }),
    () => "Hold released",
  );

  return (
    <li className="space-y-2 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{name}</span>
        <span className="text-muted-foreground">{rupees(hold.amount)}</span>
        <Badge variant={hold.state === "active" ? "destructive" : "secondary"}>{hold.state === "active" ? "On hold" : "Waiting for approval"}</Badge>
      </div>
      <p className="break-words text-xs text-muted-foreground">{hold.reason}</p>
      {hold.state === "pending" && own ? (
        <p className="text-xs text-muted-foreground">You asked for this hold, so someone else must decide it.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label={`Reason for ${name}`} placeholder="Reason, at least 5 characters" className="h-9 max-w-xs" maxLength={1000}
            value={reason} disabled={disabled} onChange={(event) => { setReason(event.target.value); }} />
          {hold.state === "active"
            ? <Button type="button" size="sm" disabled={blocked} onClick={release}>Release hold</Button>
            : (
              <>
                <Button type="button" size="sm" disabled={blocked} onClick={() => { decide(true); }}>Approve hold</Button>
                <Button type="button" size="sm" variant="outline" disabled={blocked} onClick={() => { decide(false); }}>Reject</Button>
              </>
            )}
        </div>
      )}
    </li>
  );
}
