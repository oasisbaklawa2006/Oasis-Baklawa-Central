import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { LoadFailed } from "@/components/admin/LoadFailed";
import type { Database } from "@/integrations/supabase/types";
import {
  decideFinanceDispatchClearance,
  issueFinalInvoice,
  receiveSubmittedB2bDpls,
  recordEwayEvidence,
  type FinanceExitFacts,
} from "@/lib/order-authority/financeExitAuthorityClient";
import {
  buildFinalPaymentPiCorrelationId,
  buildFinalPaymentPiIdempotencyKey,
  issueFinalPaymentPiRevision,
  type FinalPaymentPiFacts,
  type FinalPaymentPiPaymentAction,
} from "@/lib/order-authority/finalPaymentPiAuthorityClient";
import {
  financeExitStage,
  loadGovernedFinanceExitProjection,
} from "@/lib/order-authority/financeExitProjection";
import { isGovernedHttpsPaymentLink } from "@/lib/order-authority/governedPaymentLink";
import { BalancePaymentForm } from "@/components/admin/BalancePaymentForm";
import { OrderDocumentField } from "@/components/admin/OrderDocumentField";
import { AcceptedOrderPolicyPanel } from "@/components/admin/OaFinPay002ReviewPanels";
import { StagedCommercialPolicyPanel, financeCompanyOptions } from "@/components/admin/StagedCommercialPolicyPanel";
import { coreErrorText } from "@/lib/coreErrorText";
import { clearOrderForDispatch } from "@/lib/order-authority/orderAuthorityClient";

type FinanceOrder = Pick<
  Database["public"]["Tables"]["orders"]["Row"],
  "id" | "order_number" | "status" | "company_id" | "sales_order_value"
> & { company?: { business_name: string } | null };

function money(value: number | null | undefined) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(value ?? 0);
}

function localCalendarDate() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function deadlineLabel(value: string | null) {
  if (!value) return "After the final invoice";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

/** Orders Finance works on here: packed and not yet through the gate. */
const EXIT_STATUSES = ["packed_ready", "awaiting_final_payment", "cleared_for_dispatch"];
const RELEASED_STATUSES = ["cleared_for_dispatch", "dispatched", "delivered", "closed"];
const statusWords = (status: string | null) => {
  const words = (status ?? "").replace(/_/g, " ");
  return words ? words[0].toUpperCase() + words.slice(1) : "Status not known";
};

/** The balance request comes first: a PI requests final payment, and the final invoice only follows a settled balance. */
const STEPS = [
  { label: "Packing list", keys: ["packing_list"] },
  { label: "Balance", keys: ["request", "payment"] },
  { label: "Invoice", keys: ["invoice"] },
  { label: "E-way bill", keys: ["eway"] },
  { label: "Clearance", keys: ["clearance", "release"] },
];

/** Each step only opens once these exist, so a gap means that the page is out of date. */
function known(id: string | null | undefined, what: string): string {
  if (!id) throw new Error(`The ${what} is missing. Refresh the page and try again.`);
  return id;
}

const PAYMENT_OPTIONS: { action: FinalPaymentPiPaymentAction; label: string; instructions: string }[] = [
  { action: "BANK_TRANSFER", label: "Bank transfer", instructions: "Please transfer the balance to our bank account and share the reference number." },
  { action: "PAY_NOW", label: "Payment link", instructions: "Please pay the balance with the payment link." },
  { action: "CONTACT_FINANCE", label: "Contact our accounts team", instructions: "Please contact our accounts team to settle the balance." },
];

function StepCard({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <div className="space-y-4 rounded-xl border bg-card p-4">
      <div>
        <h2 className="font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{note}</p>
      </div>
      {children}
    </div>
  );
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words font-medium tabular-nums">{value}</dd></div>
);

function stage(facts: FinanceExitFacts | null, finalPaymentPi: FinalPaymentPiFacts | null) {
  return financeExitStage(facts, finalPaymentPi);
}

const AdminAccountsRelease = () => {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const focusOrderId = searchParams.get("orderId")?.trim() || null;
  const [orders, setOrders] = useState<FinanceOrder[]>([]);
  const [selected, setSelected] = useState<FinanceOrder | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [factsError, setFactsError] = useState<string | null>(null);
  const [facts, setFacts] = useState<FinanceExitFacts | null>(null);
  const [finalPaymentPi, setFinalPaymentPi] = useState<FinalPaymentPiFacts | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<string | null>(null);

  const [finalPaymentDocumentReference, setFinalPaymentDocumentReference] = useState("");
  const [finalPaymentAction, setFinalPaymentAction] = useState<FinalPaymentPiPaymentAction>("BANK_TRANSFER");
  const [finalPaymentLink, setFinalPaymentLink] = useState("");
  const [finalPaymentInstructions, setFinalPaymentInstructions] = useState(PAYMENT_OPTIONS[0].instructions);

  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(localCalendarDate);
  const [invoiceDocumentReference, setInvoiceDocumentReference] = useState("");

  const [ewayStatus, setEwayStatus] = useState<"VALIDATED" | "NOT_REQUIRED" | null>(null);
  const [ewayNumber, setEwayNumber] = useState("");
  const [ewayDocumentReference, setEwayDocumentReference] = useState("");
  const [ewayReason, setEwayReason] = useState("");
  const [ewayValidUntil, setEwayValidUntil] = useState("");

  const [loadFailed, setLoadFailed] = useState(false);

  const loadOrders = useCallback(async (selectedId?: string) => {
    setLoading(true);
    const { data, error } = await supabase
      .from("orders")
      .select("id,order_number,status,company_id,sales_order_value,company:companies(business_name)")
      .not("status", "in", '("draft","cart")')
      .order("created_at", { ascending: false });
    setLoadFailed(Boolean(error));
    if (error) toast.error(coreErrorText(error, "Could not load the orders."));
    const rows = (data ?? []) as FinanceOrder[];
    setOrders(rows);
    if (selectedId && selectedIdRef.current === selectedId) {
      const fresh = rows.find((order) => order.id === selectedId);
      if (fresh) setSelected(fresh);
    }
    setLoading(false);
  }, []);

  const refreshFacts = useCallback(async (order: FinanceOrder) => {
    try {
      const projection = await loadGovernedFinanceExitProjection(order.id);
      if (selectedIdRef.current === order.id) {
        setFacts(projection.facts);
        setFinalPaymentPi(projection.finalPaymentPi);
      }
    } catch (error) {
      if (selectedIdRef.current === order.id) {
        setFacts(null);
        setFinalPaymentPi(null);
        setFactsError(coreErrorText(error, "Could not load this order."));
      }
    }
  }, []);

  const choose = useCallback(async (order: FinanceOrder) => {
    selectedIdRef.current = order.id;
    setSelected(order);
    // Nothing typed or attached for one order may be carried into another.
    setFactsError(null);
    setFinalPaymentDocumentReference("");
    setFinalPaymentLink("");
    setInvoiceNumber("");
    setInvoiceDocumentReference("");
    setEwayStatus(null);
    setEwayNumber("");
    setEwayDocumentReference("");
    setEwayReason("");
    setEwayValidUntil("");
    setFacts(null);
    setFinalPaymentPi(null);
    await refreshFacts(order);
  }, [refreshFacts]);

  useEffect(() => {
    void loadOrders(focusOrderId ?? undefined);
  }, [loadOrders, focusOrderId]);

  useEffect(() => {
    if (!focusOrderId || loading) return;
    const target = orders.find((order) => order.id === focusOrderId);
    if (!target) {
      if (orders.length > 0) {
        toast.error("That order was not found.");
      }
      return;
    }
    if (selectedIdRef.current === focusOrderId) return;
    void choose(target);
  }, [focusOrderId, loading, orders, choose]);

  const run = async (name: string, done: string, action: () => Promise<unknown>) => {
    const actionOrder = selected;
    const actionOrderId = actionOrder?.id ?? null;
    setActing(name);
    try {
      await action();
      toast.success(done);
      if (actionOrder && selectedIdRef.current === actionOrderId) {
        await refreshFacts(actionOrder);
        await loadOrders(actionOrderId ?? undefined);
      } else {
        await loadOrders();
      }
    } catch (error) {
      toast.error(coreErrorText(error));
      // One action can hold two Core steps; show how far it got.
      if (actionOrder && selectedIdRef.current === actionOrderId) await refreshFacts(actionOrder);
    } finally {
      setActing(null);
    }
  };

  const actorId = user?.id ?? "";
  const finalPaymentInputIncomplete =
    !finalPaymentDocumentReference.trim() ||
    !finalPaymentInstructions.trim() ||
    (finalPaymentAction === "PAY_NOW" && !isGovernedHttpsPaymentLink(finalPaymentLink));
  const invoiceInputIncomplete =
    !invoiceNumber.trim() ||
    !invoiceDate.trim() ||
    !invoiceDocumentReference.trim();
  const ewayInputIncomplete =
    !ewayStatus || (ewayStatus === "VALIDATED" ? !ewayNumber.trim() || !ewayDocumentReference.trim() : !ewayReason.trim());

  const visibleOrders = showAll ? orders : orders.filter((order) => EXIT_STATUSES.includes(order.status ?? "") || order.id === selected?.id);
  const step = !facts ? null
    : !facts.financeDplReceiptId ? "packing_list"
      : facts.dispatchCleared ? "release"
        : facts.finalInvoiceId && facts.ewayEvidenceId ? "clearance"
          : facts.finalInvoiceId ? "eway"
            : finalPaymentPi?.available ? (finalPaymentPi.settled === true ? "invoice" : "payment")
              : "request";
  const position = STEPS.findIndex((entry) => entry.keys.includes(step ?? ""));
  const released = Boolean(selected && RELEASED_STATUSES.includes(selected.status ?? ""));

  return (
    <div className="space-y-6" data-testid="macro-finance-clearance-surface">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-display-h2 text-foreground">Accounts and release</h1>
          <p className="mt-1 text-sm text-muted-foreground">Take a packed order from the balance payment to the gate.</p>
        </div>
        <Button variant="outline" className="min-h-11" onClick={() => void loadOrders(selected?.id)} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="mr-2 h-4 w-4" aria-hidden />}
          Refresh
        </Button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.6fr)]">
        <section className="self-start rounded-xl border bg-card" aria-label="Orders">
          <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
            <h2 className="font-semibold">{showAll ? "All orders" : "Packed orders"}</h2>
            <button type="button" className="min-h-11 px-1 text-sm font-medium text-primary underline-offset-2 hover:underline" onClick={() => { setShowAll((value) => !value); }}>
              {showAll ? "Show packed only" : "Show all"}
            </button>
          </div>
          <div className="max-h-[320px] divide-y overflow-auto lg:max-h-[680px]">
            {loading && orders.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden />Loading orders…</p>
            ) : null}
            {!loading && loadFailed ? <LoadFailed what="the orders" onRetry={() => void loadOrders(selected?.id)} /> : null}
            {!loading && !loadFailed && visibleOrders.length === 0 ? <p role="status" className="p-6 text-sm text-muted-foreground">No packed order is waiting for Finance.</p> : null}
            {visibleOrders.map((order) => (
              <button
                key={order.id}
                type="button"
                aria-pressed={selected?.id === order.id}
                onClick={() => void choose(order)}
                disabled={acting !== null}
                className={`w-full p-4 text-left transition-colors hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-60 ${selected?.id === order.id ? "bg-muted" : ""}`}
              >
                <span className="block break-words font-medium">{order.company?.business_name ?? "Customer"}</span>
                <span className="mt-1 flex justify-between gap-2 text-sm text-muted-foreground">
                  <span>{order.order_number ?? order.id.slice(0, 8)}</span>
                  <span className="tabular-nums">{money(order.sales_order_value)}</span>
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">{statusWords(order.status)}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="min-w-0 space-y-4">
          {!selected ? (
            <div className="rounded-xl border bg-card p-10 text-center text-muted-foreground">Choose an order to see what it needs next.</div>
          ) : !facts ? (
            <div role="status" className="rounded-xl border bg-card p-10 text-center text-muted-foreground">
              {factsError ? <>
                <p className="text-destructive">{factsError}</p>
                <Button variant="outline" className="mt-3 min-h-11" onClick={() => void choose(selected)}>Try again</Button>
              </> : "Loading the order…"}
            </div>
          ) : (
            <>
              <div className="rounded-xl border bg-card p-4">
                <p className="text-sm text-muted-foreground">{selected.company?.business_name ?? "Customer"} · {selected.order_number ?? selected.id.slice(0, 8)}</p>
                <p className="mt-1 text-lg font-semibold">{released && !facts.dispatchProofId ? "Released to the gate" : stage(facts, finalPaymentPi)}</p>
                <ol className="mt-3 grid grid-cols-3 gap-1 sm:grid-cols-5" aria-label="Steps">
                  {STEPS.map((entry, index) => {
                    const done = index < position || released;
                    return (
                      <li
                        key={entry.label}
                        aria-current={!done && index === position ? "step" : undefined}
                        className={`flex items-center justify-center gap-1 rounded-md px-1 py-1.5 text-center text-xs font-semibold ${
                          done ? "bg-emerald-50 text-emerald-800" : index === position ? "bg-foreground text-background" : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {done ? <Check className="h-3 w-3 shrink-0" aria-label="Done" /> : null}{entry.label}
                      </li>
                    );
                  })}
                </ol>
                {finalPaymentPi?.available || facts.invoiceNumber ? (
                  <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                    {finalPaymentPi?.available ? <>
                      <Fact label="Order total with tax" value={money(finalPaymentPi.finalPayableTotal)} />
                      <Fact label="Received so far" value={money(finalPaymentPi.creditedOrPaidTotal)} />
                      <Fact label="Balance" value={money(finalPaymentPi.balanceDue)} />
                    </> : null}
                    {facts.invoiceNumber ? <Fact label="Final invoice" value={`${facts.invoiceNumber}${facts.invoiceDate ? `, ${facts.invoiceDate}` : ""}`} /> : null}
                    {facts.ewayEvidenceId ? <Fact label="E-way bill" value={facts.ewayBillNumber ?? "Not needed"} /> : null}
                    {facts.complaintDeadline ? <Fact label="Complaints until" value={deadlineLabel(facts.complaintDeadline)} /> : null}
                  </dl>
                ) : null}
              </div>

              {step === "packing_list" ? (
                <StepCard title="Accept the packing list" note="Dispatch sends it after the cartons are packed and locked. The balance is worked out from it.">
                  <Button
                    className="min-h-11"
                    disabled={!actorId || acting !== null}
                    onClick={() => void run("dpl", "Packing list accepted.", () => receiveSubmittedB2bDpls(selected.id, `central-finance-dpl-review:${selected.id}`, actorId))}
                  >
                    {acting === "dpl" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Accept packing list
                  </Button>
                </StepCard>
              ) : null}

              {step === "request" ? (
                <StepCard title="Ask the customer for the balance" note="The amount comes from the packing list and the agreed prices. The customer sees it in the Buyers app.">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="balance-action">How they pay</Label>
                      <select
                        id="balance-action"
                        className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                        value={finalPaymentAction}
                        onChange={(event) => {
                          const option = PAYMENT_OPTIONS.find(({ action }) => action === event.target.value);
                          if (!option) return;
                          setFinalPaymentAction(option.action);
                          setFinalPaymentInstructions(option.instructions);
                        }}
                      >
                        {PAYMENT_OPTIONS.map(({ action, label }) => <option key={action} value={action}>{label}</option>)}
                      </select>
                    </div>
                    {finalPaymentAction === "PAY_NOW" ? (
                      <div className="space-y-1">
                        <Label htmlFor="balance-link">Payment link</Label>
                        <Input id="balance-link" value={finalPaymentLink} onChange={(event) => { setFinalPaymentLink(event.target.value); }} placeholder="https://…" />
                      </div>
                    ) : null}
                    <div className="space-y-1 sm:col-span-2">
                      <Label htmlFor="balance-note">Note to the customer</Label>
                      <Input id="balance-note" value={finalPaymentInstructions} onChange={(event) => { setFinalPaymentInstructions(event.target.value); }} />
                    </div>
                    <div className="sm:col-span-2">
                      <OrderDocumentField label="Revised proforma" orderId={selected.id} actorId={actorId} value={finalPaymentDocumentReference} onChange={setFinalPaymentDocumentReference} />
                    </div>
                  </div>
                  <Button
                    className="min-h-11"
                    disabled={!actorId || !facts.piId || !facts.commercialVersionId || acting !== null || finalPaymentInputIncomplete}
                    onClick={() => void run("final-payment-pi", "Balance request sent.", async () => {
                      const request = {
                        orderId: selected.id,
                        piId: known(facts.piId, "proforma"),
                        commercialVersionId: known(facts.commercialVersionId, "order version"),
                        financeDplReceiptId: known(facts.financeDplReceiptId, "packing list"),
                        documentReference: finalPaymentDocumentReference.trim(),
                        paymentAction: finalPaymentAction,
                        paymentLink: finalPaymentAction === "PAY_NOW" ? finalPaymentLink.trim() : null,
                        paymentInstructions: finalPaymentInstructions.trim(),
                        reason: "Packing list and agreed prices checked",
                      };
                      const identity = JSON.stringify(request);
                      return issueFinalPaymentPiRevision({
                        ...request,
                        sourceChannel: "CENTRAL",
                        sourceReference: `accounts-release:${selected.id}`,
                        correlationId: await buildFinalPaymentPiCorrelationId("issue", identity),
                        idempotencyKey: await buildFinalPaymentPiIdempotencyKey("issue", identity),
                        actorId,
                      });
                    })}
                  >
                    {acting === "final-payment-pi" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Ask for the balance
                  </Button>
                </StepCard>
              ) : null}

              {step === "payment" && facts.piId && facts.commercialVersionId ? (
                <StepCard title="Record the balance payment" note={`${money(finalPaymentPi?.balanceDue)} is still to come.`}>
                  <BalancePaymentForm
                    key={`${selected.id}:${finalPaymentPi?.balanceDue}`}
                    orderId={selected.id}
                    piId={facts.piId}
                    commercialVersionId={facts.commercialVersionId}
                    balanceDue={finalPaymentPi?.balanceDue ?? 0}
                    actorId={actorId}
                    onRecorded={() => refreshFacts(selected)}
                  />
                </StepCard>
              ) : null}

              {step === "invoice" ? (
                <StepCard title="Issue the final invoice" note="The customer has 10 days to raise a complaint. Invoice date is Day 1.">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1"><Label htmlFor="invoice-number">Invoice number</Label><Input id="invoice-number" value={invoiceNumber} onChange={(event) => { setInvoiceNumber(event.target.value); }} placeholder="As in Tally" /></div>
                    <div className="space-y-1"><Label htmlFor="invoice-date">Invoice date</Label><Input id="invoice-date" type="date" value={invoiceDate} onChange={(event) => { setInvoiceDate(event.target.value); }} /></div>
                    <div className="sm:col-span-2">
                      <OrderDocumentField label="Final invoice" orderId={selected.id} actorId={actorId} value={invoiceDocumentReference} onChange={setInvoiceDocumentReference} />
                    </div>
                  </div>
                  <Button
                    className="min-h-11"
                    disabled={
                      !actorId ||
                      !facts.piId ||
                      !facts.commercialVersionId ||
                      !finalPaymentPi?.available ||
                      finalPaymentPi.settled !== true ||
                      acting !== null ||
                      invoiceInputIncomplete
                    }
                    onClick={() => void run("invoice", "Final invoice issued.", () => issueFinalInvoice({
                      orderId: selected.id,
                      piId: known(facts.piId, "proforma"),
                      commercialVersionId: known(facts.commercialVersionId, "order version"),
                      financeDplReceiptId: known(facts.financeDplReceiptId, "packing list"),
                      invoiceNumber,
                      invoiceDate,
                      documentReference: invoiceDocumentReference,
                      reason: "Packing list and payment checked",
                      actorId,
                    }))}
                  >
                    {acting === "invoice" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Issue final invoice
                  </Button>
                </StepCard>
              ) : null}

              {step === "eway" ? (
                <StepCard title="Add the e-way bill" note="Decide this for every shipment. The gate checks it.">
                  <fieldset className="flex flex-wrap gap-4 text-sm">
                    <legend className="sr-only">Does this shipment need an e-way bill?</legend>
                    {([["VALIDATED", "It has an e-way bill"], ["NOT_REQUIRED", "It does not need one"]] as const).map(([value, label]) => (
                      <label key={value} className="flex min-h-11 items-center gap-2">
                        <input type="radio" name="eway" value={value} checked={ewayStatus === value} onChange={() => { setEwayStatus(value); }} />{label}
                      </label>
                    ))}
                  </fieldset>
                  {ewayStatus === "VALIDATED" ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1"><Label htmlFor="eway-number">E-way bill number</Label><Input id="eway-number" inputMode="numeric" value={ewayNumber} onChange={(event) => { setEwayNumber(event.target.value); }} /></div>
                      <div className="space-y-1"><Label htmlFor="eway-until">Valid until</Label><Input id="eway-until" type="datetime-local" value={ewayValidUntil} onChange={(event) => { setEwayValidUntil(event.target.value); }} /></div>
                      <div className="sm:col-span-2">
                        <OrderDocumentField label="E-way bill" orderId={selected.id} actorId={actorId} value={ewayDocumentReference} onChange={setEwayDocumentReference} />
                      </div>
                    </div>
                  ) : null}
                  {ewayStatus === "NOT_REQUIRED" ? (
                    <div className="space-y-1"><Label htmlFor="eway-reason">Why not?</Label><Input id="eway-reason" value={ewayReason} onChange={(event) => { setEwayReason(event.target.value); }} placeholder="For example: below the limit for this state" /></div>
                  ) : null}
                  <Button
                    className="min-h-11"
                    disabled={!actorId || acting !== null || ewayInputIncomplete}
                    onClick={() => void run("eway", "E-way bill saved.", async () => {
                      if (!ewayStatus) return;
                      await recordEwayEvidence({
                        finalInvoiceId: known(facts.finalInvoiceId, "final invoice"),
                        status: ewayStatus,
                        ewayBillNumber: ewayStatus === "VALIDATED" ? ewayNumber : null,
                        documentReference: ewayStatus === "VALIDATED" ? ewayDocumentReference : null,
                        policyReason: ewayStatus === "VALIDATED" ? "E-way bill checked against the final invoice" : ewayReason.trim(),
                        validUntil: ewayStatus === "VALIDATED" && ewayValidUntil ? new Date(ewayValidUntil).toISOString() : null,
                        actorId,
                      });
                    })}
                  >
                    {acting === "eway" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Save
                  </Button>
                </StepCard>
              ) : null}

              {step === "clearance" ? (
                <StepCard title="Clear for dispatch" note="Payment, invoice and e-way bill are done. This lets the goods leave the factory.">
                  <Button
                    className="min-h-11"
                    data-testid="macro-finance-clearance-action"
                    disabled={!actorId || acting !== null}
                    onClick={() => void run("clearance", "Cleared. The cartons can be loaded.", async () => {
                      await decideFinanceDispatchClearance({
                        finalInvoiceId: known(facts.finalInvoiceId, "final invoice"),
                        decision: "GRANTED",
                        reason: "Final settlement and governed movement evidence verified",
                        evidenceReference: `central-finance-dispatch-review:${selected.id}`,
                        actorId,
                      });
                      await clearOrderForDispatch(selected.id);
                    })}
                  >
                    {acting === "clearance" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Clear for dispatch
                  </Button>
                </StepCard>
              ) : null}

              {step === "release" && !released ? (
                <StepCard title="Release to the gate" note="Finance has cleared this shipment, but the order was not moved on yet.">
                  <Button className="min-h-11" disabled={acting !== null} onClick={() => void run("order-clear", "Released to the gate.", () => clearOrderForDispatch(selected.id))}>
                    {acting === "order-clear" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Release to the gate
                  </Button>
                </StepCard>
              ) : null}

              {released ? (
                <p role="status" className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
                  Finance is done with this order. Dispatch loads the cartons and the gate checks them out.
                </p>
              ) : null}
              <AcceptedOrderPolicyPanel orderId={selected.id} companyId={selected.company_id} />
            </>
          )}
        </section>
      </div>

      <StagedCommercialPolicyPanel companies={financeCompanyOptions(orders)} actionSections={["receipts", "offline"]} />
    </div>
  );
};

export default AdminAccountsRelease;
