import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Loader2, RefreshCw, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useWhatsAppPermissions } from "@/hooks/useWhatsAppPermissions";
import {
  fetchWhatsAppCaseInboundMessages,
  type CaseInboundMessage,
  type WhatsAppCaseDecisionSnapshot,
} from "@/lib/wa-governance/caseDecisionDesk";
import {
  acceptWhatsAppCaseHandoff,
  confirmWhatsAppOriginalCommunicator,
  decideWhatsAppCaseProposedChange,
  fetchWhatsAppCommercialLayers,
  newWhatsAppCaseCommercialActionKey,
  proposeWhatsAppCaseChange,
  releaseReviewedWhatsAppCaseReply,
  searchWhatsAppCaseParties,
  type WhatsAppCasePartyCandidate,
  type WhatsAppCommercialLayers,
} from "@/lib/wa-governance/caseCommercialLayers";

const TEAMS = ["SALES","FINANCE","QUALITY","DISPATCH","LOGISTICS","PRODUCTION","PACKAGING","OPERATIONS","CUSTOMER_SERVICE"] as const;
const CHANGE_TYPES = ["PRODUCT_SUBSTITUTION","QUANTITY","UNIT","PACKAGING","PRICE","DELIVERY_DATE","DELIVERY_LOCATION","OTHER"] as const;

function text(item: Record<string, unknown>, key: string): string {
  return typeof item[key] === "string" ? item[key] as string : "";
}
function numberText(item: Record<string, unknown>, key: string): string {
  const value = item[key];
  return typeof value === "number" ? String(value) : value == null ? "" : String(value);
}
function human(value: string): string {
  return value ? value.replace(/_/g, " ").toLowerCase().replace(/(^|\s)\S/g, (letter) => letter.toUpperCase()) : "—";
}
/** Staff type plain words. They are stored under one key, so Core still receives an object. */
function plainValue(textValue: string, key: string): Record<string, string> {
  return { [key]: textValue.trim() };
}

export function OperatorInboxCommercialLayers({
  packetId,
  snapshot,
  onReload,
}: {
  packetId: string;
  snapshot: WhatsAppCaseDecisionSnapshot;
  onReload: () => Promise<void>;
}) {
  const authority = useWhatsAppPermissions();
  const caseId = snapshot.communicationCase?.id ?? "";
  const [layers, setLayers] = useState<WhatsAppCommercialLayers | null>(null);
  const [messages, setMessages] = useState<CaseInboundMessage[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submittingIdentity = useMemo(
    () => snapshot.identities.find((item) => text(item, "identity_role") === "SUBMITTING_SENDER") ?? null,
    [snapshot.identities],
  );
  const originalIdentity = useMemo(
    () => snapshot.identities.find((item) => text(item, "identity_role") === "ORIGINAL_COMMUNICATOR") ?? null,
    [snapshot.identities],
  );

  const [originalPartyType, setOriginalPartyType] = useState<"EMPLOYEE"|"CUSTOMER"|"CONTACT"|"COMPANY"|"UNKNOWN">("CONTACT");
  const [originalPartyId, setOriginalPartyId] = useState("");
  const [originalLabel, setOriginalLabel] = useState("");
  const [originalPhone, setOriginalPhone] = useState("");
  const [originalMethod, setOriginalMethod] = useState<""|"DIRECT_MESSAGE"|"FORWARDED_MESSAGE"|"CALLBACK"|"EMPLOYEE_REPORT"|"CUSTOMER_NOMINATED"|"OPERATOR_VERIFIED">("");
  const [originalEvidence, setOriginalEvidence] = useState("");
  const [sameAsSender, setSameAsSender] = useState(false);
  const [partyQuery, setPartyQuery] = useState("");
  const [partyResults, setPartyResults] = useState<WhatsAppCasePartyCandidate[]>([]);
  const [partySearchBusy, setPartySearchBusy] = useState(false);
  const [partySearchError, setPartySearchError] = useState<string | null>(null);

  const [proposalInterpretationId, setProposalInterpretationId] = useState("");
  const [proposalType, setProposalType] = useState<string>("QUANTITY");
  const [proposalRequested, setProposalRequested] = useState("");
  const [proposalValue, setProposalValue] = useState("");
  const [proposalReason, setProposalReason] = useState("");
  const [decisionReason, setDecisionReason] = useState<Record<string,string>>({});
  const [decisionAuthority, setDecisionAuthority] = useState<Record<string,string>>({});
  const [decisionMessageId, setDecisionMessageId] = useState<Record<string,string>>({});

  const [handoffTeam, setHandoffTeam] = useState("OPERATIONS");
  const [handoffReason, setHandoffReason] = useState("");
  const [handoffOpenWork, setHandoffOpenWork] = useState("");

  const [reviewEvidenceReference, setReviewEvidenceReference] = useState<Record<string,string>>({});
  const [reviewDecisionBasis, setReviewDecisionBasis] = useState<Record<string,string>>({});

  const load = async () => {
    if (!caseId) return;
    const [nextLayers, nextMessages] = await Promise.all([
      fetchWhatsAppCommercialLayers(supabase, caseId),
      fetchWhatsAppCaseInboundMessages(supabase, packetId),
    ]);
    setLayers(nextLayers);
    setMessages(nextMessages);
  };

  useEffect(() => {
    let cancelled = false;
    if (!caseId) { setLayers(null); setMessages([]); return () => { cancelled = true; }; }
    void Promise.all([fetchWhatsAppCommercialLayers(supabase, caseId), fetchWhatsAppCaseInboundMessages(supabase, packetId)])
      .then(([nextLayers, nextMessages]) => {
        if (!cancelled) { setLayers(nextLayers); setMessages(nextMessages); }
      })
      .catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : "Could not load commercial layers"); });
    return () => { cancelled = true; };
  }, [caseId, packetId]);

  // Identifies the in-flight (or most recently started) party search. Bumped
  // whenever party type, query, or case changes, so a response that resolves
  // after its inputs are superseded can never apply its results.
  const partySearchRequestRef = useRef(0);

  // MC#629 activation repair: the original communicator is never silently
  // prefilled from SUBMITTING_SENDER. Forwarding does not transfer
  // authorship, so an employee's transport identity must not become the
  // default "original communicator" guess. An operator may explicitly
  // declare the two are the same person (direct-message case only), but
  // that is a deliberate action with its own evidence requirement, not an
  // automatic default -- see handleSameAsSender below.
  //
  // The whole draft (not just sameAsSender) is reset on a case change so a
  // confirmation for a new case can never carry a previous case's party,
  // label, phone, method, evidence, or a stale in-flight search response.
  useEffect(() => {
    partySearchRequestRef.current += 1;
    setSameAsSender(false);
    setOriginalPartyType("CONTACT");
    setOriginalPartyId("");
    setOriginalLabel("");
    setOriginalPhone("");
    setOriginalMethod("");
    setOriginalEvidence("");
    setPartyQuery("");
    setPartyResults([]);
    setPartySearchBusy(false);
    setPartySearchError(null);
  }, [caseId]);

  const handleSameAsSender = () => {
    if (!submittingIdentity) return;
    const partyType = text(submittingIdentity, "party_type");
    if (["EMPLOYEE", "CUSTOMER", "CONTACT", "COMPANY", "UNKNOWN"].includes(partyType)) {
      setOriginalPartyType(partyType as typeof originalPartyType);
    }
    setOriginalPartyId(text(submittingIdentity, "party_id"));
    setOriginalLabel(text(submittingIdentity, "display_label"));
    setOriginalPhone(text(submittingIdentity, "phone_e164"));
    setOriginalMethod("DIRECT_MESSAGE");
    setSameAsSender(true);
  };

  // Any manual edit after a "same as sender" declaration must invalidate it
  // -- same_as_submitting_sender must never be submitted true for an
  // identity the operator has since changed.
  const editOriginalField = <T,>(setter: (value: T) => void) => (value: T) => {
    setSameAsSender(false);
    setter(value);
  };

  const searchParties = async () => {
    if (originalPartyType === "UNKNOWN") return;
    const requestId = ++partySearchRequestRef.current;
    const searchType = originalPartyType === "CUSTOMER" ? "COMPANY" : originalPartyType;
    const query = partyQuery;
    setPartySearchBusy(true);
    setPartySearchError(null);
    try {
      const results = await searchWhatsAppCaseParties(supabase, searchType, query);
      // Discard results for a since-superseded party type or query -- an
      // operator switching mid-search must never see candidates of the
      // wrong kind selectable under the new type.
      if (requestId !== partySearchRequestRef.current) return;
      setPartyResults(results);
    } catch (caught) {
      if (requestId !== partySearchRequestRef.current) return;
      setPartySearchError(caught instanceof Error ? caught.message : "Party search failed");
    } finally {
      if (requestId === partySearchRequestRef.current) setPartySearchBusy(false);
    }
  };

  const selectParty = (candidate: WhatsAppCasePartyCandidate) => {
    setOriginalPartyId(candidate.id);
    setOriginalLabel(candidate.displayLabel);
    setOriginalPhone(candidate.phone ?? "");
    setOriginalMethod("");
    setOriginalEvidence("");
    setSameAsSender(false);
  };

  const run = async (name: string, operation: () => Promise<unknown>, success: string) => {
    setBusy(name); setError(null); setFeedback(null);
    try {
      await operation();
      await Promise.all([load(), onReload()]);
      setFeedback(success);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : `${name} failed`);
    } finally { setBusy(null); }
  };

  if (!caseId) return null;
  const mayTriage = authority.has("wa.intake.triage");
  const mayDraft = authority.has("wa.draft.manage");
  const mayAssign = authority.has("wa.intake.assign");
  const mayReply = authority.has("wa.reply.send");
  const mayDisclose = authority.has("wa.disclosure.authorize");
  const pendingProposals = layers?.proposedChanges.filter((item) => text(item,"authority_status") === "REQUIRES_APPROVAL") ?? [];
  const reviewDrafts = snapshot.outboundDecisions.filter((item) => text(item,"status") === "DRAFT");

  return (
    <div className="mt-2 space-y-2" data-operator-inbox-interactive>
      <details className="rounded border border-slate-200 bg-white">
        <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-slate-800">What they asked for, line by line</summary>
        <div className="border-t border-slate-100 p-3 text-xs">
          <p className="mb-2 text-slate-600">Their own words, and how the AI read each line.</p>
          <div className="grid gap-2 lg:grid-cols-2">
            {(layers?.requestedLines ?? []).map((line) => {
              const lineId = text(line,"id");
              const interpretation = layers?.interpretations.find((item) => text(item,"requested_line_id") === lineId);
              return (
                <div key={lineId} className="rounded border border-slate-200 bg-slate-50 p-2">
                  <p className="font-semibold text-slate-800">Customer requested</p>
                  <p className="mt-1 whitespace-pre-wrap text-slate-700">{text(line,"verbatim_request") || "No text"}</p>
                  {text(line,"superseded_at") ? <p className="mt-1 text-[10px] font-semibold uppercase text-amber-700">Replaced by a later message</p> : null}
                  <div className="mt-2 rounded border border-slate-200 bg-white p-2">
                    <p className="font-semibold text-slate-700">How the AI read it</p>
                    <p className="mt-1 text-slate-600">Quantity: {interpretation ? numberText(interpretation,"quantity") || "not clear" : "—"} {interpretation ? text(interpretation,"unit") : ""}</p>
                    <p className="text-slate-600">Confidence: {interpretation ? numberText(interpretation,"confidence") : "—"}</p>
                    <p className="text-slate-600">Source: {interpretation ? human(text(interpretation,"inference_source")) : "—"}</p>
                  </div>
                </div>
              );
            })}
            {!layers?.requestedLines.length ? <p className="text-slate-500">No order lines were read from this message.</p> : null}
          </div>
          {(layers?.confirmations.length ?? 0) > 0 ? (
            <div className="mt-3">
              <p className="font-semibold text-slate-800">Customer confirmations</p>
              {layers?.confirmations.map((item) => <p key={text(item,"id")} className="mt-1 rounded bg-emerald-50 px-2 py-1 text-emerald-900">Version {numberText(item,"version")} · {human(text(item,"status"))}</p>)}
            </div>
          ) : null}
          {(layers?.paymentProofs.length ?? 0) > 0 ? (
            <div className="mt-3">
              <p className="font-semibold text-slate-800">Payment proof</p>
              {layers?.paymentProofs.map((item) => <p key={text(item,"id")} className="mt-1 rounded bg-slate-50 px-2 py-1">{human(text(item,"receipt_status"))} · claimed {numberText(item,"claimed_amount") || "amount not extracted"}</p>)}
              <p className="mt-1 text-[11px] text-slate-500">Not counted as paid until Finance verifies it.</p>
            </div>
          ) : null}
          <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => void run("layers-refresh", load, "Refreshed.")} disabled={busy !== null}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </details>

      <details className="rounded border border-slate-200 bg-white" >
        <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-slate-800">Who really wrote this (for forwarded messages)</summary>
        <div className="border-t border-slate-100 p-3 text-xs">
          {originalIdentity ? (
            <div className="rounded border border-emerald-200 bg-emerald-50 p-2 text-emerald-900">
              <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" /> Confirmed: {text(originalIdentity,"display_label") || "Original writer"}
            </div>
          ) : (
            <>
              <p className="mb-2 text-slate-600">If someone forwarded this, say who first wrote it and how you know.</p>

              {submittingIdentity ? (
                <div className="mb-3 rounded border border-slate-200 bg-slate-50 p-2">
                  <p className="text-slate-700">Sent by: <span className="font-semibold">{text(submittingIdentity, "display_label") || text(submittingIdentity, "phone_e164") || "unknown"}</span></p>
                  <Button type="button" size="sm" variant="outline" className="mt-2" disabled={busy !== null} onClick={handleSameAsSender}>
                    The sender wrote it themselves
                  </Button>
                  {sameAsSender ? <p className="mt-1 text-[11px] font-semibold uppercase text-amber-700">Say below how you know, then confirm.</p> : null}
                </div>
              ) : null}

              <div className="grid gap-2 sm:grid-cols-2">
                <select className="h-9 rounded border border-input bg-background px-2" value={originalPartyType} onChange={(event) => { partySearchRequestRef.current += 1; setPartySearchBusy(false); setPartySearchError(null); setOriginalPartyType(event.target.value as typeof originalPartyType); setOriginalPartyId(""); setOriginalLabel(""); setOriginalPhone(""); setOriginalMethod(""); setOriginalEvidence(""); setPartyQuery(""); setPartyResults([]); setSameAsSender(false); }}>
                  {["CONTACT","CUSTOMER","EMPLOYEE","COMPANY","UNKNOWN"].map((item) => <option key={item} value={item}>{human(item)}</option>)}
                </select>
                <select className="h-9 rounded border border-input bg-background px-2" value={originalMethod} onChange={(event) => editOriginalField(setOriginalMethod)(event.target.value as typeof originalMethod)}>
                  <option value="">How do you know?</option>
                  {["DIRECT_MESSAGE","FORWARDED_MESSAGE","CALLBACK","EMPLOYEE_REPORT","CUSTOMER_NOMINATED","OPERATOR_VERIFIED"].map((item) => <option key={item} value={item}>{human(item)}</option>)}
                </select>
              </div>

              {originalPartyType === "UNKNOWN" ? (
                <p className="mt-2 rounded border border-amber-200 bg-amber-50 p-2 text-amber-900">The writer stays unknown. You still need to verify the customer.</p>
              ) : (
                <div className="mt-2 rounded border border-slate-200 p-2">
                  <p className="mb-1 font-semibold text-slate-700">Search {human(originalPartyType === "CUSTOMER" ? "COMPANY" : originalPartyType).toLowerCase()} records</p>
                  <div className="flex gap-2">
                    <Input value={partyQuery} onChange={(event) => { partySearchRequestRef.current += 1; setPartySearchBusy(false); setPartyQuery(event.target.value); setPartyResults([]); }} placeholder="Search name / phone…" />
                    <Button type="button" variant="outline" size="sm" disabled={partySearchBusy || partyQuery.trim().length < 2} onClick={() => void searchParties()}>Search</Button>
                  </div>
                  {partySearchError ? <p className="mt-1 text-amber-900" role="alert">{partySearchError}</p> : null}
                  {partyResults.length ? (
                    <div className="mt-2 max-h-36 space-y-1 overflow-y-auto">
                      {partyResults.map((candidate) => (
                        <button key={candidate.id} type="button" className={`w-full rounded px-2 py-1.5 text-left ${originalPartyId === candidate.id ? "bg-emerald-50 ring-1 ring-emerald-300" : "hover:bg-slate-50"}`} onClick={() => selectParty(candidate)}>
                          {candidate.displayLabel}{candidate.phone ? ` · ${candidate.phone}` : ""}{candidate.companyName ? ` · ${candidate.companyName}` : ""}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {originalPartyId ? (
                    <p className="mt-2 rounded border border-emerald-200 bg-emerald-50 p-2 text-emerald-900"><CheckCircle2 className="mr-1 inline h-3.5 w-3.5" />Selected: {originalLabel || originalPartyId}</p>
                  ) : (
                    <p className="mt-1 text-[11px] text-slate-500">Choose a record to continue.</p>
                  )}
                </div>
              )}

              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <Input value={originalLabel} onChange={(event) => editOriginalField(setOriginalLabel)(event.target.value)} placeholder="Name" />
                <Input value={originalPhone} onChange={(event) => editOriginalField(setOriginalPhone)(event.target.value)} placeholder="Phone (optional)" />
              </div>
              <Input className="mt-2" value={originalEvidence} onChange={(event) => setOriginalEvidence(event.target.value)} placeholder="How you know: called back, forwarded from…" />

              <Button type="button" size="sm" className="mt-2" disabled={!mayTriage || busy !== null || !originalMethod || !originalLabel.trim() || !originalEvidence.trim() || (originalPartyType !== "UNKNOWN" && !originalPartyId.trim())}
                onClick={() => void run("original-communicator", () => confirmWhatsAppOriginalCommunicator(supabase, {
                  caseId, partyType: originalPartyType, partyId: originalPartyId || null, displayLabel: originalLabel, phoneE164: originalPhone || null,
                  verificationMethod: originalMethod as "DIRECT_MESSAGE"|"FORWARDED_MESSAGE"|"CALLBACK"|"EMPLOYEE_REPORT"|"CUSTOMER_NOMINATED"|"OPERATOR_VERIFIED", evidence: { note: originalEvidence, packet_id: packetId, same_as_submitting_sender: sameAsSender },
                  idempotencyKey: newWhatsAppCaseCommercialActionKey("original", caseId),
                }), "Writer confirmed.")}>Confirm writer</Button>
            </>
          )}
        </div>
      </details>

      <details className="rounded border border-slate-200 bg-white">
        <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-slate-800">Suggest a change to the customer</summary>
        <div className="border-t border-slate-100 p-3 text-xs">
          <div className="grid gap-2 sm:grid-cols-2">
            <select className="h-9 rounded border border-input bg-background px-2" value={proposalType} onChange={(event) => setProposalType(event.target.value)}>
              {CHANGE_TYPES.map((item) => <option key={item} value={item}>{human(item)}</option>)}
            </select>
            <select className="h-9 rounded border border-input bg-background px-2" value={proposalInterpretationId} onChange={(event) => setProposalInterpretationId(event.target.value)}>
              <option value="">The whole order</option>
              {(layers?.interpretations ?? []).map((item) => <option key={text(item,"id")} value={text(item,"id")}>{[numberText(item,"quantity"), text(item,"unit")].filter(Boolean).join(" ") || "A line with no quantity"}</option>)}
            </select>
            <Textarea value={proposalRequested} onChange={(event) => setProposalRequested(event.target.value)} placeholder="They asked for, e.g. 3 kg" />
            <Textarea value={proposalValue} onChange={(event) => setProposalValue(event.target.value)} placeholder="We suggest, e.g. 5 kg" />
          </div>
          <Input className="mt-2" value={proposalReason} onChange={(event) => setProposalReason(event.target.value)} placeholder="Why do we suggest this?" />
          <Button type="button" size="sm" className="mt-2" disabled={!mayDraft || busy !== null || !proposalReason.trim() || !proposalRequested.trim() || !proposalValue.trim()}
            onClick={() => void run("proposal-create", () => proposeWhatsAppCaseChange(supabase, {
              caseId, interpretationId: proposalInterpretationId || null, changeType: proposalType,
              requestedValue: plainValue(proposalRequested,"value"), proposedValue: plainValue(proposalValue,"value"),
              reason: proposalReason, idempotencyKey: newWhatsAppCaseCommercialActionKey("proposal",caseId),
            }), "Suggestion saved. The order has not changed.")}>Save suggestion</Button>

          {pendingProposals.map((item) => {
            const changeId = text(item,"id");
            const eligibleMessages = messages.filter((message) => !message.created_at || !text(item,"created_at") || Date.parse(message.created_at) >= Date.parse(text(item,"created_at")));
            return (
              <div key={changeId} className="mt-3 rounded border border-amber-200 bg-amber-50 p-2">
                <p className="font-semibold text-amber-950">{human(text(item,"change_type"))} · needs approval</p>
                <p className="mt-1 text-amber-900">{text(item,"reason")}</p>
                <Input className="mt-2" value={decisionReason[changeId] ?? ""} onChange={(event) => setDecisionReason((current) => ({...current,[changeId]:event.target.value}))} placeholder="Why?" />
                <Input className="mt-2" value={decisionAuthority[changeId] ?? ""} onChange={(event) => setDecisionAuthority((current) => ({...current,[changeId]:event.target.value}))} placeholder="Who allowed this? (only if the customer did not confirm)" />
                <select className="mt-2 h-9 w-full rounded border border-input bg-background px-2" value={decisionMessageId[changeId] ?? ""} onChange={(event) => setDecisionMessageId((current) => ({...current,[changeId]:event.target.value}))}>
                  <option value="">Message where the customer agreed</option>
                  {eligibleMessages.map((message) => <option key={message.id} value={message.id}>{message.packet_sequence ?? "?"}. {(message.content ?? `[${message.message_type ?? "media"}]`).slice(0,90)}</option>)}
                </select>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={!mayDraft || busy !== null || !(decisionReason[changeId] ?? "").trim() || !(decisionAuthority[changeId] ?? "").trim()}
                    onClick={() => void run(`proposal-operator-${changeId}`, () => decideWhatsAppCaseProposedChange(supabase, { changeId, decision:"OPERATOR_APPROVED", authorityReference:decisionAuthority[changeId], reason:decisionReason[changeId], idempotencyKey:newWhatsAppCaseCommercialActionKey("proposal-operator",caseId) }), "Approved.")}>Approve without the customer</Button>
                  <Button type="button" size="sm" disabled={!mayDraft || busy !== null || !(decisionReason[changeId] ?? "").trim() || !(decisionMessageId[changeId] ?? "")}
                    onClick={() => void run(`proposal-customer-${changeId}`, () => decideWhatsAppCaseProposedChange(supabase, { changeId, decision:"CUSTOMER_APPROVED", sourceMessageId:decisionMessageId[changeId], reason:decisionReason[changeId], idempotencyKey:newWhatsAppCaseCommercialActionKey("proposal-customer",caseId) }), "Customer agreed. Saved.")}>Customer confirmed</Button>
                  <Button type="button" size="sm" variant="destructive" disabled={!mayDraft || busy !== null || !(decisionReason[changeId] ?? "").trim()}
                    onClick={() => void run(`proposal-reject-${changeId}`, () => decideWhatsAppCaseProposedChange(supabase, { changeId, decision:"REJECTED", reason:decisionReason[changeId], idempotencyKey:newWhatsAppCaseCommercialActionKey("proposal-reject",caseId) }), "Rejected.")}>Reject</Button>
                </div>
              </div>
            );
          })}
        </div>
      </details>

      {reviewDrafts.length ? (
        <details className="rounded border border-amber-300 bg-amber-50" open>
          <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-amber-950"><ShieldAlert className="mr-1 inline h-3.5 w-3.5" />Replies waiting for a check</summary>
          <div className="border-t border-amber-200 p-3 text-xs">
            {reviewDrafts.map((item) => {
              const decisionId = text(item,"id");
              return (
                <div key={decisionId} className="mb-3 rounded border border-amber-200 bg-white p-2">
                  <p className="whitespace-pre-wrap text-slate-700">{text(item,"message_body")}</p>
                  <Input className="mt-2" value={reviewEvidenceReference[decisionId] ?? ""} onChange={(event) => setReviewEvidenceReference((current) => ({...current,[decisionId]:event.target.value}))} placeholder="What did you check? Price list, finance, stock, dispatch plan" />
                  <Textarea className="mt-2" value={reviewDecisionBasis[decisionId] ?? ""} onChange={(event) => setReviewDecisionBasis((current) => ({...current,[decisionId]:event.target.value}))} placeholder="Why is this reply correct?" />
                  <Button type="button" size="sm" className="mt-2" disabled={!mayReply || busy !== null || !(reviewEvidenceReference[decisionId] ?? "").trim() || !(reviewDecisionBasis[decisionId] ?? "").trim()}
                    onClick={() => void run(`reviewed-reply-${decisionId}`, () => releaseReviewedWhatsAppCaseReply(supabase, { outboundDecisionId:decisionId, evidenceReference:reviewEvidenceReference[decisionId], decisionBasis:reviewDecisionBasis[decisionId], idempotencyKey:newWhatsAppCaseCommercialActionKey("reviewed-reply",caseId) }), "Reply is on its way.")}>Send reply</Button>
                  {!mayDisclose ? <p className="mt-1 text-[11px] text-amber-800">Prices and balances also need a manager signed in with the authenticator code.</p> : null}
                </div>
              );
            })}
          </div>
        </details>
      ) : null}

      <details className="rounded border border-slate-200 bg-white">
        <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-slate-800">Take over this message</summary>
        <div className="border-t border-slate-100 p-3 text-xs">
          <p className="mb-2 text-slate-600">You become responsible for it. Say why, and what is still open.</p>
          <select className="h-9 w-full rounded border border-input bg-background px-2" value={handoffTeam} onChange={(event) => setHandoffTeam(event.target.value)}>
            {TEAMS.map((team) => <option key={team} value={team}>{human(team)}</option>)}
          </select>
          <Input className="mt-2" value={handoffReason} onChange={(event) => setHandoffReason(event.target.value)} placeholder="Why are you taking over?" />
          <Textarea className="mt-2" value={handoffOpenWork} onChange={(event) => setHandoffOpenWork(event.target.value)} placeholder="What is still open? e.g. finance to confirm the payment" />
          <Button type="button" size="sm" className="mt-2" disabled={!mayAssign || busy !== null || !snapshot.communicationCase?.accountable_owner_id || !handoffReason.trim() || !handoffOpenWork.trim()}
            onClick={() => void run("handoff", () => acceptWhatsAppCaseHandoff(supabase, { caseId, toTeam:handoffTeam, reason:handoffReason, openWorkSnapshot:plainValue(handoffOpenWork,"pending"), idempotencyKey:newWhatsAppCaseCommercialActionKey("handoff",caseId) }), "You now own this message.")}>Take over</Button>
        </div>
      </details>

      {busy ? <p className="text-xs text-slate-500"><Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" />Saving…</p> : null}
      {feedback ? <p className="text-xs font-medium text-emerald-800">{feedback}</p> : null}
      {error ? <p className="text-xs text-amber-900" role="alert">{error}</p> : null}
    </div>
  );
}
