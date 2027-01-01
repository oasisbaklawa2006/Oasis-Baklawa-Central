import { useCallback, useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { canUseAuthenticator } from "@/lib/auth/staffAuthenticatorRoles";
import { coreErrorText } from "@/lib/coreErrorText";
import {
  buildFinanceOperationsCorrelationId,
  buildFinanceOperationsIdempotencyKey,
  decideFinanceOperationsClearance,
} from "@/lib/order-authority/financeClearanceAuthorityClient";

const PAGE = 1000;
// Core refuses everyone else; hiding the button only spares them the refusal.
const WITHDRAW_ROLES = ["FINANCE_HEAD", "ADMIN", "SUPER_ADMIN"];

function readClearanceEvents(from: number) {
  return supabase
    .from("finance_clearance_events")
    .select("id, order_id, proforma_invoice_id, commercial_version_id, decision, created_at")
    .eq("clearance_type", "OPERATIONS")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + PAGE - 1);
}

type ClearanceEvent = NonNullable<Awaited<ReturnType<typeof readClearanceEvents>>["data"]>[number];
type Grant = ClearanceEvent & { orderNumber: string };

async function loadEvents(from = 0, earlier: ClearanceEvent[] = []): Promise<ClearanceEvent[]> {
  const { data, error } = await readClearanceEvents(from);
  if (error) throw new Error("Operations clearances could not be read. Try again.");
  const rows = [...earlier, ...data];
  return data.length < PAGE ? rows : loadEvents(from + PAGE, rows);
}

/** The newest decision on an order is the one in force, so only orders whose newest is a grant are listed. */
async function loadGrants(): Promise<Grant[]> {
  const newest = new Map<string, ClearanceEvent>();
  for (const event of await loadEvents()) {
    if (!newest.has(event.order_id)) newest.set(event.order_id, event);
  }
  const grants = [...newest.values()].filter((event) => event.decision === "GRANTED");
  if (grants.length === 0) return [];
  const orders = await supabase.from("orders").select("id, order_number").in("id", grants.map((g) => g.order_id));
  if (orders.error) throw new Error("The cleared orders could not be read. Try again.");
  const numbers = new Map(orders.data.map((order) => [order.id, order.order_number]));
  return grants.map((grant) => ({ ...grant, orderNumber: numbers.get(grant.order_id) ?? grant.order_id }));
}

export default function OperationsClearancePanel() {
  const { user, role } = useAuth();
  const id = useId();
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reasons, setReasons] = useState<Partial<Record<string, string>>>({});

  const reload = useCallback(async () => {
    try {
      setGrants(await loadGrants());
      setReadError(null);
    } catch (failure) {
      setReadError(coreErrorText(failure));
    }
  }, []);

  useEffect(() => {
    void reload();
    supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(
      ({ data }) => { setVerified(data?.currentLevel === "aal2"); },
      () => { setVerified(false); },
    );
  }, [reload]);

  const withdraw = async (grant: Grant, reason: string) => {
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      // The same grant and reason give the same key, so a retry after a lost answer is not recorded twice.
      const identity = JSON.stringify([grant.id, "REVOKED", reason]);
      await decideFinanceOperationsClearance({
        orderId: grant.order_id,
        piId: grant.proforma_invoice_id,
        commercialVersionId: grant.commercial_version_id,
        decision: "REVOKED",
        reason,
        evidenceReference: `finance_clearance_event:${grant.id}`,
        sourceChannel: "CENTRAL",
        sourceReference: `clearance-withdrawal:${grant.order_id}`,
        correlationId: await buildFinanceOperationsCorrelationId(identity),
        idempotencyKey: await buildFinanceOperationsIdempotencyKey(identity),
        actorId: user.id,
      });
      toast.success(`Clearance withdrawn for ${grant.orderNumber}`);
      await reload();
    } catch (failure) {
      setError(coreErrorText(failure));
    } finally {
      setBusy(false);
    }
  };

  const mayWithdraw = WITHDRAW_ROLES.includes(role ?? "") && verified === true;

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-4" aria-labelledby={`${id}-heading`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id={`${id}-heading`} className="text-base font-semibold">Operations clearances in force</h2>
          <p className="text-xs text-muted-foreground">
            Withdrawing stops the next release step. It does not recall work already released; put a hold on the order for that.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void reload()}>Reload clearances</Button>
      </div>

      {verified === false && (
        <p className="rounded-md bg-muted p-3 text-sm">
          Withdrawing a clearance needs an authenticator code.{" "}
          {canUseAuthenticator(role)
            ? <Link to="/security/mfa" className="font-medium underline">Verify authenticator</Link>
            : "Your role can't set one up, so ask finance or an admin."}
        </p>
      )}
      {readError && <p role="alert" className="text-sm text-destructive">{readError}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!grants && !readError && <p role="status" className="text-sm text-muted-foreground">Loading clearances…</p>}
      {grants?.length === 0 && <p className="text-sm text-muted-foreground">No clearance is in force.</p>}
      <ul className="divide-y divide-border">
        {grants?.map((grant) => {
          const reason = (reasons[grant.id] ?? "").trim();
          return (
            <li key={grant.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
              <span className="min-w-32 font-medium">{grant.orderNumber}</span>
              <span className="text-xs text-muted-foreground">Granted {new Date(grant.created_at).toLocaleDateString("en-IN")}</span>
              {mayWithdraw && (
                <>
                  <Input
                    className="h-9 w-full sm:ml-auto sm:w-64"
                    aria-label={`Reason for withdrawing ${grant.orderNumber}`}
                    placeholder="Reason"
                    maxLength={1000}
                    disabled={busy}
                    value={reasons[grant.id] ?? ""}
                    onChange={(event) => { setReasons((all) => ({ ...all, [grant.id]: event.target.value })); }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    aria-label={`Withdraw clearance for ${grant.orderNumber}`}
                    disabled={busy || reason.length < 5}
                    onClick={() => void withdraw(grant, reason)}
                  >
                    Withdraw
                  </Button>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
