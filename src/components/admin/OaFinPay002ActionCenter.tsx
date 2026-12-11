import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { normalizeRole } from "@/lib/auth-routing";
import { inr, rupeesToMinor } from "@/lib/order-authority/oaFinPay002Format";
import { FinanceActionHeldError, getRepaymentReview, listWalletWithdrawals, type RepaymentRow, type WithdrawalRow } from "@/lib/order-authority/oaFinPay002Client";
import {
  confirmCustody, creditInvoiceVariance, decideBeneficiary, decideWithdrawal, dishonourCheque, getCreditExposure, listBeneficiaries, listOfflineWorkflow,
  listReceipts, markChequeDeposited, postReceipt, realizeCheque, reconcileDishonourHold, proposeFinalInvoiceCreditTerm, releaseCreditExposure, reserveCreditExposure, reviewCash, setInvoiceDueDate,
  type BeneficiaryRow, type CreditExposure, type OfflineWorkflowRow, type ReceiptRow, type WithdrawalAction,
} from "@/lib/order-authority/oaFinPay002ActionsClient";

const APPROVER_ROLES = new Set(["FINANCE_HEAD", "OWNER", "ADMIN", "SUPER_ADMIN"]);
const FINANCE_ROLES = new Set([...APPROVER_ROLES, "FINANCE_EXEC"]);

type Result<T> = { state: "loading" } | { state: "failed"; message: string } | { state: "ready"; value: T };
/**
 * `identity` is who and what is being read (actor and company): changing it clears the data so another company's facts
 * are never shown. `token` only asks for a refresh: the previous Core facts stay on screen while it reloads.
 */
function useRead<T>(identity: string, token: number, load: () => Promise<T>): Result<T> {
  const [state, setState] = useState<{ identity: string; data: Result<T> }>({ identity, data: { state: "loading" } });
  useEffect(() => {
    let current = true;
    setState(s => (s.identity === identity ? s : { identity, data: { state: "loading" } }));
    void load().then(value => { if (current) setState({ identity, data: { state: "ready", value } }); })
      .catch(error => { if (current) setState({ identity, data: { state: "failed", message: error instanceof Error ? error.message : "Core read unavailable" } }); });
    return () => { current = false; };
  }, [identity, token, load]);
  return state.identity === identity ? state.data : { state: "loading" };
}
function ReadStatus<T>({ result }: { result: Result<T> }) {
  if (result.state === "loading") return <p role="status" className="text-xs text-muted-foreground">Loading Core facts…</p>;
  if (result.state === "failed") return <p role="alert" className="text-sm text-destructive">{result.message}</p>;
  return null;
}

type OutcomeKind = "ok" | "warn" | "held" | "error";
type Reported = { kind: OutcomeKind; text: string };
const OutcomeContext = createContext<((o: Reported) => void) | null>(null);

export type FieldSpec = { name: string; label: string; kind?: "text" | "date" | "number"; placeholder?: string; optional?: boolean };
type Outcome = { tone: "ok" | "warn"; text: string };
/**
 * One governed Finance action. It never claims success unless `run` resolves with a Core-confirmed outcome. The same
 * idempotency key is reused for a retry of identical input and replaced only after a confirmed outcome. When Core has
 * not granted execution of the RPC in this environment, the control reports that plainly and records nothing.
 */
export function GovernedAction({ title, hint, fields, submitLabel, run, onDone, confirmation }: {
  title: string; hint?: string; fields: readonly FieldSpec[]; submitLabel: string; confirmation?: string;
  run: (values: Record<string, string>, key: string) => Promise<Outcome>; onDone?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setLocal] = useState<Reported | null>(null);
  const report = useContext(OutcomeContext);
  const setMessage = (m: Reported | null) => { if (m && report) report({ kind: m.kind, text: `${title}: ${m.text}` }); else setLocal(m); };
  const inFlight = useRef(false);
  const retry = useRef<{ identity: string; key: string } | null>(null);
  const ready = (!confirmation || confirmed) && fields.every(f => f.optional || (values[f.name] ?? "").trim().length > 0);
  const submit = async () => {
    if (!ready || inFlight.current) return;
    const identity = JSON.stringify(values);
    const key = retry.current?.identity === identity ? retry.current.key : crypto.randomUUID();
    retry.current = { identity, key };
    inFlight.current = true; setBusy(true); setMessage(null);
    try {
      const outcome = await run(values, key);
      setMessage({ kind: outcome.tone, text: outcome.text });
      retry.current = null; setValues({}); setConfirmed(false); onDone?.();
    } catch (error) {
      if (error instanceof FinanceActionHeldError) setMessage({ kind: "held", text: error.message });
      else setMessage({ kind: "error", text: `${error instanceof Error ? error.message : "Not confirmed"}. Nothing was recorded as done; refresh Core facts before retrying.` });
    } finally { inFlight.current = false; setBusy(false); }
  };
  return <div className="rounded-md border p-2 space-y-2" data-testid="governed-action">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-medium">{title}</p>
      <Button type="button" variant="outline" size="sm" aria-expanded={open} onClick={() => { setOpen(o => !o); }}>{open ? "Close" : "Open"}</Button>
    </div>
    {open && <div className="space-y-2">
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        {fields.map(f => <label key={f.name} className="text-xs">{f.label}{f.optional ? " (optional)" : ""}
          <input className="mt-1 block w-full rounded-md border bg-background p-2 text-sm" type={f.kind ?? "text"} placeholder={f.placeholder} value={values[f.name] ?? ""} disabled={busy}
            onChange={e => { setConfirmed(false); setValues(v => ({ ...v, [f.name]: e.target.value })); }} />
        </label>)}
      </div>
      {confirmation && <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => { setConfirmed(e.target.checked); }} />{confirmation}</label>}
      <Button type="button" size="sm" disabled={!ready || busy} onClick={() => void submit()}>{busy ? "Waiting for Core…" : submitLabel}</Button>
    </div>}
    {message && <p role={message.kind === "error" ? "alert" : "status"} className={`text-xs ${message.kind === "error" ? "text-destructive" : message.kind === "held" || message.kind === "warn" ? "font-medium" : ""}`} data-testid={`governed-action-${message.kind}`}>{message.text}</p>}
  </div>;
}
const REASON: FieldSpec = { name: "reason", label: "Reason" };
const EVIDENCE: FieldSpec = { name: "evidence", label: "Evidence reference" };

/** Holds the latest action outcome so Core\'s confirmation stays visible after the list behind it refreshes. */
function Section({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  const [outcome, setOutcome] = useState<Reported | null>(null);
  return <OutcomeContext.Provider value={setOutcome}>
    <section className="space-y-2 border-t pt-3" aria-label={title}>
      <h3 className="text-sm font-semibold">{title}</h3><p className="text-xs text-muted-foreground">{note}</p>
      {outcome && <p role={outcome.kind === "error" ? "alert" : "status"} className={`text-xs ${outcome.kind === "error" ? "text-destructive" : outcome.kind === "ok" ? "" : "font-medium"}`} data-testid={`governed-action-${outcome.kind}`}>{outcome.text}</p>}
      {children}
    </section>
  </OutcomeContext.Provider>;
}

// ---------------------------------------------------------------- Beneficiaries and wallet withdrawals
const WITHDRAWAL_STEPS: Partial<Record<string, { action: WithdrawalAction; label: string; bank?: boolean }[]>> = {
  requested: [{ action: "reserve", label: "Reserve funds" }, { action: "reject", label: "Reject request" }],
  reserved: [{ action: "authorize_payout", label: "Authorize payout (independent approver)" }, { action: "cancel", label: "Cancel before payout (releases the reservation)" }],
  payout_pending: [{ action: "confirm_paid", label: "Confirm bank payout", bank: true }, { action: "confirm_failed", label: "Confirm payout failed (restores wallet)" }],
};
function BeneficiarySection({ companyId, canApprove, actorKey, refresh, bump }: { companyId: string; canApprove: boolean; actorKey: string; refresh: number; bump: () => void }) {
  const identity = `${actorKey}:${companyId}`;
  const loadB = useCallback(() => listBeneficiaries(companyId), [companyId]);
  const loadW = useCallback(() => listWalletWithdrawals(companyId), [companyId]);
  const ben = useRead<BeneficiaryRow[]>(identity, refresh, loadB);
  const wd = useRead<WithdrawalRow[]>(identity, refresh, loadW);
  return <Section title="Verified beneficiaries and wallet withdrawals" note="Payout goes only to a beneficiary Finance has verified, by someone other than who submitted it. Nothing here moves money at a bank; payout is confirmed against a bank reference.">
    <ReadStatus result={ben} />
    {ben.state === "ready" && (ben.value.length === 0 ? <p className="text-xs text-muted-foreground">No beneficiaries submitted.</p> : ben.value.map(b => <div key={b.id} className="rounded-md border p-2 space-y-2" data-testid="beneficiary-row">
      <p className="text-sm">{b.holder} · {b.bank} · {b.ifsc} · ****{b.last4} · <span className="font-medium">{b.state}</span></p>
      <p className="text-xs break-all text-muted-foreground">Proof {b.proofReference}</p>
      {canApprove && b.state === "pending" && <>
        <GovernedAction title="Verify beneficiary" hint="You cannot verify a beneficiary you submitted." fields={[REASON, EVIDENCE]} submitLabel="Verify" onDone={bump}
          run={async (v, k) => { const r = await decideBeneficiary({ beneficiaryId: b.id, action: "verify", reason: v.reason, evidenceReference: v.evidence, eventKey: k }); return { tone: "ok", text: r.alreadyApplied ? "Already verified." : "Core confirmed the beneficiary as verified." }; }} />
        <GovernedAction title="Reject beneficiary" fields={[REASON, EVIDENCE]} submitLabel="Reject" onDone={bump}
          run={async (v, k) => { await decideBeneficiary({ beneficiaryId: b.id, action: "reject", reason: v.reason, evidenceReference: v.evidence, eventKey: k }); return { tone: "ok", text: "Core confirmed the rejection." }; }} />
      </>}
      {canApprove && b.state === "verified" && <GovernedAction title="Revoke beneficiary" hint="Core refuses this while a withdrawal to this beneficiary is open." fields={[REASON, EVIDENCE]} submitLabel="Revoke" onDone={bump}
        run={async (v, k) => { await decideBeneficiary({ beneficiaryId: b.id, action: "revoke", reason: v.reason, evidenceReference: v.evidence, eventKey: k }); return { tone: "ok", text: "Core confirmed the revocation." }; }} />}
    </div>))}
    <ReadStatus result={wd} />
    {wd.state === "ready" && (wd.value.length === 0 ? <p className="text-xs text-muted-foreground">No withdrawal requests returned by Core.</p> : wd.value.map(w => <div key={w.requestId} className="rounded-md border p-2 space-y-2" data-testid="withdrawal-row">
      <p className="text-sm">{inr(w.amountMinor)} · {w.destinationReference} · <span className="font-medium">{w.status.replace(/_/g, " ")}</span></p>
      <p className="text-xs text-muted-foreground break-all" data-testid="withdrawal-beneficiary">Beneficiary {w.beneficiaryId}{w.beneficiaryProofReference ? ` · proof ${w.beneficiaryProofReference}` : ""}</p>
      {canApprove && (WITHDRAWAL_STEPS[w.status] ?? []).map(step => <GovernedAction key={step.action} title={step.label} fields={step.bank ? [REASON, EVIDENCE, { name: "bank", label: "Bank payout reference" }] : [REASON, EVIDENCE]} submitLabel={step.label} onDone={bump}
        run={async (v, k) => { const r = await decideWithdrawal({ requestId: w.requestId, action: step.action, reason: v.reason, evidenceReference: v.evidence, eventKey: k, bankReference: step.bank ? v.bank : undefined }); return { tone: "ok", text: `Core confirmed status: ${r.status.replace(/_/g, " ")}.` }; }} />)}
    </div>))}
  </Section>;
}

// ---------------------------------------------------------------- Receipts and variance
function ReceiptSection({ companyId, canApprove, actorKey, invoices, refresh, bump }: { companyId: string; canApprove: boolean; actorKey: string; invoices: RepaymentRow[]; refresh: number; bump: () => void }) {
  const load = useCallback(() => listReceipts(companyId), [companyId]);
  const receipts = useRead<ReceiptRow[]>(`${actorKey}:${companyId}`, refresh, load);
  return <Section title="Receipts and variance" note="A verified bank receipt is recognised once, applied to open invoices (selected first, then oldest first) and any excess is credited to Oasis Wallet. Nothing is refunded automatically.">
    <ReadStatus result={receipts} />
    {receipts.state === "ready" && (receipts.value.length === 0 ? <p className="text-xs text-muted-foreground">No receipts posted.</p> : <div className="max-h-48 overflow-auto space-y-1">
      {receipts.value.map(r => <p key={r.id} className="text-xs rounded-md border p-2" data-testid="receipt-row">{r.bankReference} · {inr(r.amountMinor)} · applied {inr(r.appliedMinor)} · wallet {inr(r.walletCreditMinor)} · {r.receivedOn}</p>)}
    </div>)}
    {canApprove && <>
      <GovernedAction title="Post verified bank receipt" hint="Amount in rupees. Leave selected proforma invoices empty to allocate oldest first. Unallocated excess becomes wallet credit."
        fields={[{ name: "bank", label: "Bank reference (UTR / SWIFT)" }, { name: "amount", label: "Amount (₹)", placeholder: "e.g. 35000.00" }, { name: "date", label: "Received on", kind: "date" },
          { name: "proof", label: "Proof reference" }, { name: "verification", label: "Verification evidence" }, { name: "selected", label: "Selected proforma invoice IDs, comma separated", optional: true }]}
        submitLabel="Post receipt" onDone={bump}
        run={async (v, k) => {
          const amountMinor = rupeesToMinor(v.amount); if (amountMinor === null || amountMinor <= 0) throw new Error("Enter a valid rupee amount");
          const selected = (v.selected || "").split(",").map(s => s.trim()).filter(Boolean);
          const r = await postReceipt({ companyId, bankReference: v.bank, amountMinor, receivedOn: v.date, proofEvidenceReference: v.proof, verificationEvidenceReference: v.verification, selectedInvoiceIds: selected, idempotencyKey: k });
          return { tone: "ok", text: `Core posted ${inr(r.amountMinor)}: ${inr(r.appliedMinor)} applied to ${r.allocations.length} invoice(s), ${inr(r.walletCreditMinor)} credited to wallet. No refund was made.${r.alreadyApplied ? " (Already posted.)" : ""}` };
        }} />
      <GovernedAction title="Credit post-dispatch invoice variance to wallet" hint="Moves exactly the amount paid or applied above the final invoice into Oasis Wallet, once per invoice."
        fields={[{ name: "invoice", label: "Final invoice (ID)", placeholder: invoices[0]?.invoiceId ?? "" }]} submitLabel="Credit variance" onDone={bump}
        run={async (v, k) => { const r = await creditInvoiceVariance({ finalInvoiceId: v.invoice.trim(), idempotencyKey: k }); return { tone: "ok", text: `Core credited ${inr(r.walletCreditMinor)} to Oasis Wallet. No refund was made.` }; }} />
    </>}
  </Section>;
}

// ---------------------------------------------------------------- Offline collections
const STATE_NOTE: Partial<Record<string, string>> = {
  cash_exception: "Blocked: Core recorded a cash exception, not an accepted receipt. The list does not expose its reason; review dated collection evidence, event determination and statutory aggregate eligibility.",
  dishonour_hold: "Dishonour held: nothing was reversed because wallet funds from this receipt were already committed or a variance was already credited. Reconcile only with independently verified full replacement bank funds.",
};
function OfflineSection({ companyId, canApprove, actorKey, refresh, bump }: { companyId: string; canApprove: boolean; actorKey: string; refresh: number; bump: () => void }) {
  const load = useCallback(() => listOfflineWorkflow(companyId), [companyId]);
  const result = useRead<OfflineWorkflowRow[]>(`${actorKey}:${companyId}`, refresh, load);
  return <Section title="Cash, cheque and demand draft collections" note="A declaration is not a receipt. In-hand cash and cheques need the collecting staff member to confirm their own custody, then an independent Finance review.">
    <ReadStatus result={result} />
    {result.state === "ready" && (result.value.length === 0 ? <p className="text-xs text-muted-foreground">No cash or cheque declarations.</p> : result.value.map(d => {
      const cash = d.mode === "branch_cash" || d.mode === "in_hand_cash";
      const open = d.state === "declared" || d.state === "custody_confirmed";
      return <div key={d.declarationId} className="rounded-md border p-2 space-y-2" data-testid="offline-row">
        <p className="text-sm">{d.mode.replace(/_/g, " ")} · {inr(d.amountMinor)} · <span className="font-medium">{d.state.replace(/_/g, " ")}</span></p>
        {STATE_NOTE[d.state] && <p role="status" className="text-xs font-medium" data-testid="offline-state-note">{STATE_NOTE[d.state]}</p>}
        {d.mode !== "branch_cash" && d.state === "declared" && <GovernedAction title="I collected this — confirm my custody" hint="You are confirming that you personally hold this cash or instrument."
          fields={[REASON, EVIDENCE]} submitLabel="Confirm custody" onDone={bump}
          run={async (v, k) => { await confirmCustody({ declarationId: d.declarationId, reason: v.reason, evidenceReference: v.evidence, eventKey: k }); return { tone: "ok", text: "Core recorded you as the collector." }; }} />}
        {canApprove && cash && (open || d.state === "cash_exception") && <>
          {open && <GovernedAction title="Verify and post cash" hint="Verify the actual dated bank slip or cashbook/handover evidence. Core accepts only same-day IST declarations for normal posting. Identify the legal payer and linked event or NONE; historical/future dates require exception handling, never re-dating."
            fields={[{ name: "payer", label: "Legal payer identity key" }, { name: "event", label: "Linked event / occasion reference (type NONE if this cash belongs to no event)" },
              ...(d.mode === "branch_cash" ? [{ name: "deposit", label: "Verified bank deposit reference (from the bank slip)" }] : [{ name: "deposit", label: "Verified counter / handover receipt reference" }]), REASON, EVIDENCE]} submitLabel="Verify and post" onDone={bump}
            run={async (v, k) => {
              const noEvent = v.event.trim().toUpperCase() === "NONE";
              const r = await reviewCash({ declarationId: d.declarationId, action: "verify", reason: v.reason, evidenceReference: v.evidence, eventKey: k, payerIdentityKey: v.payer,
                eventRef: noEvent ? undefined : v.event, noEvent, bankDepositReference: v.deposit });
              if (!r.blocked) return { tone: "ok", text: "Core posted the cash receipt." };
              if (r.holdReason === "OFFLINE_COLLECTION_DATE_VERIFICATION_REQUIRED") return { tone: "warn", text: "Not accepted: collection date requires verification. Review the actual dated evidence through the governed exception process; do not re-date the declaration." };
              if (r.holdReason === "OFFLINE_COLLECTION_EVENT_DETERMINATION_REQUIRED") return { tone: "warn", text: "Not accepted: Core recorded an exception because the cash event determination is incomplete." };
              if (r.holdReason != null) return { tone: "warn", text: "Not accepted: Core recorded an unrecognized cash exception. Review the authoritative evidence before proceeding." };
              return { tone: "warn", text: "Not accepted: Core blocked this cash at the statutory limit and recorded it as an exception." };
            }} />}
          <GovernedAction title="Reject cash declaration" fields={[REASON, EVIDENCE]} submitLabel="Reject" onDone={bump}
            run={async (v, k) => { await reviewCash({ declarationId: d.declarationId, action: "reject", reason: v.reason, evidenceReference: v.evidence, eventKey: k }); return { tone: "ok", text: "Core confirmed the rejection." }; }} />
        </>}
        {canApprove && !cash && open && <GovernedAction title="Record cheque / DD deposited" fields={[EVIDENCE]} submitLabel="Mark deposited" onDone={bump}
          run={async (v, k) => { await markChequeDeposited({ declarationId: d.declarationId, evidenceReference: v.evidence, eventKey: k }); return { tone: "ok", text: "Core recorded the deposit. It is not cleared yet." }; }} />}
        {canApprove && !cash && d.state === "deposited" && <GovernedAction title="Realize cleared cheque / DD" hint="Posts a governed receipt for the declared amount."
          fields={[{ name: "bank", label: "Bank clearing reference" }, { name: "date", label: "Cleared on", kind: "date" }, { name: "evidence", label: "Clearing evidence" }]} submitLabel="Realize" onDone={bump}
          run={async (v, k) => { await realizeCheque({ declarationId: d.declarationId, bankReference: v.bank, clearedOn: v.date, clearingEvidenceReference: v.evidence, eventKey: k }); return { tone: "ok", text: "Core posted the receipt for the cleared instrument." }; }} />}
        {canApprove && d.mode === "cheque_dd" && d.state === "dishonour_hold" && d.receiptId && d.collectedByStaffId !== actorKey && <GovernedAction
          title="Reconcile dishonour with replacement funds" hint={`Full replacement of ${inr(d.amountMinor)} is required. Core checks independent AAL2 Finance authority, original receipt, bank identity and duplicate evidence. No new allocation or payout is initiated.`}
          confirmation="I independently verified the full replacement bank funds and original dated evidence."
          fields={[{ name: "bank", label: "Replacement bank reference" }, { name: "amount", label: "Replacement amount (₹)" }, { name: "date", label: "Replacement received on", kind: "date" }, REASON, EVIDENCE]}
          submitLabel="Reconcile dishonour" onDone={bump}
          run={async (v, k) => {
            const amountMinor = rupeesToMinor(v.amount);
            if (amountMinor === null || amountMinor !== d.amountMinor || !d.receiptId) throw new Error("The full original receipt amount is required");
            const r = await reconcileDishonourHold({ declarationId: d.declarationId, receiptId: d.receiptId, expectedMinor: d.amountMinor,
              amountMinor, bankReference: v.bank, receivedOn: v.date, reason: v.reason, evidenceReference: v.evidence, eventKey: k });
            const current = (await listOfflineWorkflow(companyId)).find(row => row.declarationId === d.declarationId);
            if (!current || current.state !== "dishonoured" || current.receiptId !== r.receiptId || current.amountMinor !== r.recoveredMinor) {
              throw new Error("Core acknowledged recovery but workflow readback is not confirmed; retain the same evidence and retry");
            }
            return { tone: "ok", text: `Core confirmed replacement funds of ${inr(r.recoveredMinor)} and read back the dishonoured workflow. No duplicate allocation or payout.` };
          }} />}
        {canApprove && !cash && (d.state === "deposited" || d.state === "realized" || d.state === "dishonour_hold") && <GovernedAction title={d.state === "dishonour_hold" ? "Retry dishonour reversal" : "Record dishonour"}
          hint="After clearance this reverses the receipt's allocations and any wallet surplus. If wallet funds are already committed Core holds it and reverses nothing."
          fields={[REASON, EVIDENCE]} submitLabel="Record dishonour" onDone={bump}
          run={async (v, k) => {
            const r = await dishonourCheque({ declarationId: d.declarationId, reason: v.reason, evidenceReference: v.evidence, eventKey: k });
            if (r.state === "dishonour_hold") return { tone: "warn", text: `Held, nothing reversed (${r.holdReason === "WALLET_FUNDS_COMMITTED" ? "wallet funds already committed" : "variance already credited"}). Independent verification of full replacement bank funds is required.` };
            return { tone: "ok", text: r.reversed ? `Core reversed ${inr(r.reversedAppliedMinor)} of allocations and ${inr(r.reversedWalletMinor)} of wallet credit.` : "Core recorded the dishonour. No money had been posted." };
          }} />}
      </div>;
    }))}
  </Section>;
}

// ---------------------------------------------------------------- Credit exposure, due dates and exceptions
function CreditSection({ companyId, canApprove, actorKey, invoices, refresh, bump }: { companyId: string; canApprove: boolean; actorKey: string; invoices: RepaymentRow[]; refresh: number; bump: () => void }) {
  const load = useCallback(() => getCreditExposure(companyId), [companyId]);
  const result = useRead<CreditExposure>(`${actorKey}:${companyId}`, refresh, load);
  return <Section title="Revolving credit exposure and due dates" note="Sanctioned credit is not repayment. New exposure is limited to the sanctioned limit and blocked by overdue or unconfirmed due dates unless Finance records a governed exception.">
    <ReadStatus result={result} />
    {result.state === "ready" && <>
      <div className="grid gap-1 text-sm sm:grid-cols-2" data-testid="credit-exposure">
        <p>Sanctioned limit {inr(result.value.sanctionedLimitMinor)}</p><p>Dispatched, unpaid {inr(result.value.unpaidDispatchedMinor)}</p>
        <p>Reserved {inr(result.value.activeReservedMinor)}</p><p className="font-medium">Headroom {inr(result.value.headroomMinor)}</p>
        <p>Overdue invoices {result.value.overdueCount}</p><p>Due dates unconfirmed {result.value.unconfirmedDueDates}</p>
      </div>
      <p className="text-xs text-muted-foreground" data-testid="credit-gate-status">{result.value.gateEnabled ? "Credit gate is enforced in dispatch clearance." : "Credit gate is not enforced in dispatch clearance in this environment yet."}</p>
      {result.value.reservations.filter(r => r.state === "active").map(r => <div key={r.id} className="rounded-md border p-2 space-y-2" data-testid="reservation-row">
        <p className="text-sm">Reservation {inr(r.amountMinor)} · {r.hasException ? "with overdue exception" : "no exception"}</p>
        {canApprove && <GovernedAction title="Release reservation" fields={[REASON]} submitLabel="Release" onDone={bump}
          run={async v => { await releaseCreditExposure({ reservationId: r.id, reason: v.reason }); return { tone: "ok", text: "Core released the reservation." }; }} />}
      </div>)}
    </>}
    <p role="status" className="text-xs text-muted-foreground" data-testid="credit-term-approval-held">Independent credit-term approval is held. Core does not expose an authorized proposal readback containing maker identity, company, invoice, version and approval state. No manual proposal-ID approval or inferred credit sanction is permitted.</p>
    {canApprove && <>
      {invoices.filter(i => !i.ambiguous && i.currency === "INR").map(invoice => <GovernedAction
        key={invoice.invoiceId} title={`Propose credit term — ${invoice.invoiceNumber}`} hint="For an issued invoice only. A proposal is not approval, a due date, repayment or dispatch clearance. Core requires AAL2 and an independent management checker."
        confirmation="I confirm this is a proposal only and have verified the invoice and evidence."
        fields={[{ name: "days", label: "Proposed credit days (0–365)", kind: "number" }, REASON, EVIDENCE]}
        submitLabel="Record proposal" onDone={bump}
        run={async (v, k) => {
          if (!/^\d{1,3}$/.test(v.days.trim())) throw new Error("Enter whole credit days from 0 to 365");
          const r = await proposeFinalInvoiceCreditTerm({ finalInvoiceId: invoice.invoiceId, creditDays: Number(v.days), reason: v.reason, evidenceReference: v.evidence, requestKey: k });
          return { tone: "warn", text: `Core acknowledged proposal ${r.proposalId}. Independent approval and authoritative proposal readback are not available; no credit sanction or clearance confirmed.` };
        }} />)}
      <GovernedAction title="Set invoice due date" hint={`Invoices: ${invoices.slice(0, 5).map(i => `${i.invoiceNumber} = ${i.invoiceId}`).join("; ") || "none loaded"}. Credit days must equal invoice date plus days; Core checks.`}
        fields={[{ name: "invoice", label: "Final invoice (ID)" }, { name: "date", label: "Due date", kind: "date" }, { name: "days", label: "Credit days (leave empty for an explicit commercial date)", kind: "number", optional: true }, REASON, EVIDENCE]}
        submitLabel="Set due date" onDone={bump}
        run={async (v, k) => {
          const days = (v.days || "").trim();
          const r = await setInvoiceDueDate({ finalInvoiceId: v.invoice.trim(), dueDate: v.date, basis: days ? "credit_days" : "commercial_version", creditDays: days ? Number(days) : null, reason: v.reason, evidenceReference: v.evidence, idempotencyKey: k });
          return { tone: "ok", text: `Core recorded due date version ${r.version}.` };
        }} />
      <GovernedAction title="Reserve credit exposure" hint="Reserves the part of the invoice carried by approved credit. The limit cannot be overridden. An overdue exception needs a reason of at least 10 characters and is permanently recorded."
        fields={[{ name: "invoice", label: "Final invoice (ID)" }, EVIDENCE, { name: "exception", label: "Overdue exception reason (only if Core reports overdue)", optional: true }]} submitLabel="Reserve" onDone={bump}
        run={async (v, k) => {
          const r = await reserveCreditExposure({ finalInvoiceId: v.invoice.trim(), evidenceReference: v.evidence, idempotencyKey: k, overdueExceptionReason: v.exception });
          return r.validForClearance ? { tone: "ok", text: `Core confirmed reservation of ${inr(r.amountMinor)}${r.withException ? " under a recorded overdue exception" : ""}${r.expiresAt ? ` until ${r.expiresAt}` : ""}.` } : { tone: "warn", text: `Core returned reservation state ${r.state}; it cannot fund clearance now. Refresh credit facts before proceeding.` };
        }} />
    </>}
  </Section>;
}

export type ActionSection = "beneficiaries" | "receipts" | "offline" | "credit";
function ActionCenterBody({ companyId, actorKey, canApprove, sections, refreshSignal, onConfirmed }: { companyId: string; actorKey: string; canApprove: boolean; sections: readonly ActionSection[]; refreshSignal: number; onConfirmed?: () => void }) {
  const loadInvoices = useCallback(async () => (await getRepaymentReview(companyId)).rows, [companyId]);
  const [localRefresh, setLocalRefresh] = useState(0);
  // A confirmed action can change facts shown in sibling sections, so every read in the centre refreshes together.
  const bump = useCallback(() => { setLocalRefresh(n => n + 1); onConfirmed?.(); }, [onConfirmed]);
  const refresh = localRefresh + refreshSignal;
  const invoices = useRead<RepaymentRow[]>(`${actorKey}:${companyId}`, refresh, loadInvoices);
  const rows = invoices.state === "ready" ? invoices.value : [];
  return <div className="space-y-4" data-testid="oa-fin-pay-002-action-center">
    {!canApprove && <p className="text-xs text-muted-foreground">Read-only for your role. Approvals need a Finance head or higher.</p>}
    {sections.includes("beneficiaries") && <BeneficiarySection companyId={companyId} canApprove={canApprove} actorKey={actorKey} refresh={refresh} bump={bump} />}
    {sections.includes("receipts") && <ReceiptSection companyId={companyId} canApprove={canApprove} actorKey={actorKey} invoices={rows} refresh={refresh} bump={bump} />}
    {sections.includes("offline") && <OfflineSection companyId={companyId} canApprove={canApprove} actorKey={actorKey} refresh={refresh} bump={bump} />}
    {sections.includes("credit") && <CreditSection companyId={companyId} canApprove={canApprove} actorKey={actorKey} invoices={rows} refresh={refresh} bump={bump} />}
  </div>;
}
/** Governed Finance action controls for one company. Core enforces every rule; the UI only requests and reports. */
export function OaFinPay002ActionCenter({ companyId, sections, refreshSignal = 0, onConfirmed }: { companyId: string | null | undefined; sections: readonly ActionSection[]; refreshSignal?: number; onConfirmed?: () => void }) {
  const { user, role } = useAuth();
  const normalized = normalizeRole(role) ?? "";
  if (!user || !companyId || !FINANCE_ROLES.has(normalized)) return null;
  return <ActionCenterBody key={`${user.id}:${companyId}`} companyId={companyId} actorKey={user.id} canApprove={APPROVER_ROLES.has(normalized)} sections={sections} refreshSignal={refreshSignal} onConfirmed={onConfirmed} />;
}
