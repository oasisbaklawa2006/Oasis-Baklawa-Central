import { plainAiText } from "./plainAiText";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BrainCircuit, CheckCircle2, Clipboard, Loader2, Route, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useWhatsAppPermissions } from "@/hooks/useWhatsAppPermissions";
import type { ProductResolutionAiInterpretation } from "@/lib/wa-governance/productResolutionTypes";
import {
  acceptWhatsAppAiRouting,
  newCaseRoutingIdempotencyKey,
  type WhatsAppCaseDecisionSnapshot,
} from "@/lib/wa-governance/caseDecisionDesk";
import {
  buildOperatorExceptionNarrative,
  allowsCommercialMutation,
  requiresAcceptRouting,
  requiresHumanAiConclusionDecision,
  type PacketAutonomyView,
} from "@/lib/wa-governance/orderAutonomy";
import { loadOperatorDecisionDeskState } from "@/lib/wa-governance/operatorDecisionDeskLoad";
import { OperatorInboxCaseLifecycleActions } from "./OperatorInboxCaseLifecycleActions";
import { OperatorInboxCommercialLayers } from "./OperatorInboxCommercialLayers";
import { OperatorInboxPaymentProofReview } from "./OperatorInboxPaymentProofReview";
import { goToCaseStep, nextCaseStep } from "./caseNextStep";
import { AddContactForm } from "./AddContactForm";

const DEPARTMENTS = [
  "SALES",
  "FINANCE",
  "QUALITY",
  "DISPATCH",
  "LOGISTICS",
  "PRODUCTION",
  "PACKAGING",
  "OPERATIONS",
  "CUSTOMER_SERVICE",
] as const;

function humanLabel(value: string | null | undefined): string {
  return value ? value.replace(/_/g, " ") : "Not resolved";
}

export function OperatorInboxAiDecisionDesk({
  packetId,
  interpretation,
  children,
}: {
  packetId: string;
  interpretation: ProductResolutionAiInterpretation;
  children?: ReactNode;
}) {
  const authority = useWhatsAppPermissions();
  const conclusion = interpretation.conclusion;
  const [snapshot, setSnapshot] = useState<WhatsAppCaseDecisionSnapshot | null>(null);
  const [autonomy, setAutonomy] = useState<PacketAutonomyView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [team, setTeam] = useState(conclusion?.primary_department ?? "");
  const [nextAction, setNextAction] = useState(conclusion?.recommended_action ?? "");
  const [dueAt, setDueAt] = useState("");
  const idempotencyKeyRef = useRef<string | null>(null);
  const rootRef = useRef<HTMLElement>(null);
  const [addingFor, setAddingFor] = useState<string | null>(null);
  const activePacketIdRef = useRef(packetId);
  activePacketIdRef.current = packetId;

  useEffect(() => {
    setTeam(conclusion?.primary_department ?? "");
    setNextAction(conclusion?.recommended_action ?? "");
    setDueAt("");
    setFeedback(null);
    setSaving(false);
    idempotencyKeyRef.current = null;
  }, [packetId, conclusion?.primary_department, conclusion?.recommended_action]);

  const loadDesk = async (targetPacketId = packetId) => {
    if (activePacketIdRef.current !== targetPacketId) return;
    setLoading(true);
    setError(null);
    try {
      const loaded = await loadOperatorDecisionDeskState(supabase, targetPacketId);
      if (activePacketIdRef.current !== targetPacketId) return;
      setSnapshot(loaded.snapshot);
      setAutonomy(loaded.autonomy);
    } catch (caught) {
      if (activePacketIdRef.current !== targetPacketId) return;
      setSnapshot(null);
      setAutonomy(null);
      setError(caught instanceof Error ? caught.message : "Could not load governed communication case");
    } finally {
      if (activePacketIdRef.current === targetPacketId) setLoading(false);
    }
  };

  const reload = loadDesk;

  useEffect(() => {
    let cancelled = false;
    setSnapshot(null);
    setAutonomy(null);
    setLoading(true);
    setError(null);
    void loadOperatorDecisionDeskState(supabase, packetId)
      .then((loaded) => {
        if (!cancelled && activePacketIdRef.current === packetId) {
          setSnapshot(loaded.snapshot);
          setAutonomy(loaded.autonomy);
        }
      })
      .catch((caught) => {
        if (!cancelled && activePacketIdRef.current === packetId) {
          setSnapshot(null);
          setAutonomy(null);
          setError(caught instanceof Error ? caught.message : "Could not load governed communication case");
        }
      })
      .finally(() => { if (!cancelled && activePacketIdRef.current === packetId) setLoading(false); });
    return () => { cancelled = true; };
  }, [packetId]);

  const communicationCase = snapshot?.communicationCase ?? null;
  const narrative = useMemo(
    () => buildOperatorExceptionNarrative(autonomy, conclusion?.summary ?? null),
    [autonomy, conclusion?.summary],
  );
  const showAcceptRouting = requiresAcceptRouting(autonomy) && allowsCommercialMutation(autonomy);
  const showHumanAiDecision = requiresHumanAiConclusionDecision(autonomy) && allowsCommercialMutation(autonomy);
  const mayAcceptRouting = authority.has("wa.intake.triage") && authority.has("wa.intake.assign");
  const isAssigned = communicationCase?.accountability_status === "ASSIGNED" || communicationCase?.accountability_status === "ESCALATED";
  const contributorDepartments = useMemo(
    () => conclusion?.contributor_departments ?? [],
    [conclusion?.contributor_departments],
  );

  const acceptRouting = async () => {
    if (!communicationCase || !team || !nextAction.trim() || !dueAt || !mayAcceptRouting) return;
    const targetPacketId = packetId;
    const targetCaseId = communicationCase.id;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const key = idempotencyKeyRef.current ?? newCaseRoutingIdempotencyKey(targetCaseId);
      idempotencyKeyRef.current = key;
      await acceptWhatsAppAiRouting(supabase, {
        caseId: targetCaseId,
        accountableTeam: team,
        nextAction,
        dueAt: new Date(dueAt).toISOString(),
        contributorDepartments,
        idempotencyKey: key,
      });
      if (activePacketIdRef.current !== targetPacketId) return;
      setFeedback("Saved. The team now has this task.");
      await reload(targetPacketId);
    } catch (caught) {
      if (activePacketIdRef.current === targetPacketId) {
        setError(caught instanceof Error ? caught.message : "Could not accept AI routing");
      }
    } finally {
      if (activePacketIdRef.current === targetPacketId) setSaving(false);
    }
  };

  const copyDraft = async () => {
    if (!conclusion?.draft_reply) return;
    try {
      await navigator.clipboard.writeText(conclusion.draft_reply);
      setFeedback("Copied. Nothing was sent.");
    } catch {
      setError("Could not copy the AI draft on this device.");
    }
  };

  const nextStep = communicationCase
    ? nextCaseStep({ companyId: communicationCase.company_id, status: communicationCase.status, caseType: communicationCase.case_type })
    : null;
  const hasDecision = Boolean(autonomy?.decision);
  const openTaskCount = (snapshot?.departmentTasks ?? []).filter(
    (task) => !["COMPLETED", "CANCELLED"].includes(String(task.status ?? "")),
  ).length;

  return (
    <section ref={rootRef} className="rounded-md border border-slate-300 bg-slate-50/80 p-3" aria-label="AI B2B Decision Desk">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BrainCircuit className="h-4 w-4 text-slate-700" aria-hidden />
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-800">Work on this message</p>
                      </div>
        </div>
        {interpretation.source ? (
          <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-600">
            {interpretation.source === "server" ? "AI read this" : "Older reading"}
          </span>
        ) : null}
      </div>

      {loading ? (
        <div className="mt-3 flex items-center gap-2 text-xs text-slate-600">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          Loading…
        </div>
      ) : null}

      {communicationCase ? (
        <div className="mt-3 rounded-xl border border-slate-300 bg-white p-3" data-case-card>
          <dl className="grid grid-cols-[5rem_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-slate-500">Who</dt>
            <dd className="font-medium text-slate-900">
              {!communicationCase.company_id ? "Customer not confirmed" : hasDecision ? narrative.who : "Customer confirmed"}
            </dd>
            <dt className="text-slate-500">Wants</dt>
            <dd className="text-slate-900">
              {plainAiText(conclusion?.summary ?? (hasDecision ? narrative.whatTheyWant : humanLabel(communicationCase.case_type)))}
            </dd>
            <dt className="text-slate-500">Missing</dt>
            <dd className="text-slate-900">
              {!communicationCase.company_id ? "Which customer this is" : hasDecision ? plainAiText(narrative.whatIsBlocked) : "Not checked yet. Read the message."}
            </dd>
          </dl>
          {nextStep ? (
            <Button type="button" className="mt-3 h-12 w-full text-base" onClick={() => {
              if (nextStep.target === "identity" && authority.has("wa.intake.triage")) setAddingFor(packetId);
              else goToCaseStep(rootRef.current, nextStep.target);
            }}>
              {nextStep.label}
            </Button>
          ) : (
            <p className="mt-3 text-sm font-medium text-slate-600">This case is closed.</p>
          )}
          {addingFor === packetId && !communicationCase.company_id ? (
            <AddContactForm key={packetId} caseId={communicationCase.id} packetId={packetId} onSaved={() => reload(packetId)} />
          ) : null}
          {openTaskCount > 0 ? (
            <Button type="button" variant="link" className="mr-4 mt-1 h-11 px-0" onClick={() => { goToCaseStep(rootRef.current, "tasks"); }}>
              Open tasks: {openTaskCount}
            </Button>
          ) : null}
          {showHumanAiDecision ? (
            <Button type="button" variant="link" className="mt-1 h-11 px-0" onClick={() => { goToCaseStep(rootRef.current, "correct"); }}>
              Wrong? Fix it
            </Button>
          ) : null}
        </div>
      ) : !loading ? (
        <div className="mt-3 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
          No case has been opened for this conversation yet. Read the messages and answer the customer from there.
        </div>
      ) : null}

      <details className="mt-2" data-case-more>
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-slate-800">More</summary>
        {children}

      {communicationCase ? (
        <div className="mt-2 grid gap-2 text-xs grid-cols-3">
          <div className="rounded border border-slate-200 bg-white p-2">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Case</span>
            <p className="mt-0.5 font-medium text-slate-800">{humanLabel(communicationCase.case_type)}</p>
          </div>
          <div className="rounded border border-slate-200 bg-white p-2">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Status</span>
            <p className="mt-0.5 font-medium text-slate-800">{humanLabel(communicationCase.status)}</p>
          </div>
          <div className="rounded border border-slate-200 bg-white p-2">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Team</span>
            <p className="mt-0.5 font-medium text-slate-800">
              {autonomy?.decision?.outcome === "AUTO_ELIGIBLE"
                ? narrative.queueLabel
                : isAssigned
                  ? humanLabel(communicationCase.accountable_team)
                  : narrative.queueLabel}
            </p>
          </div>
        </div>
      ) : null}

      {autonomy && (autonomy.decision || autonomy.readState === "FAILED") ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <div className="rounded border border-slate-200 bg-white p-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Who</p>
            <p className="mt-1 text-xs font-medium text-slate-800">{narrative.who}</p>
          </div>
          <div className="rounded border border-slate-200 bg-white p-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">What they want</p>
            <p className="mt-1 text-xs font-medium text-slate-800">{plainAiText(narrative.whatTheyWant)}</p>
          </div>
          <div className="rounded border border-slate-200 bg-white p-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">What AI understood</p>
            <p className="mt-1 text-xs font-medium text-slate-800">{plainAiText(narrative.whatAiUnderstood)}</p>
            <p className="mt-1 text-[11px] text-slate-500">Check it against the message.</p>
          </div>
          <div className="rounded border border-slate-200 bg-white p-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">What is unclear</p>
            <p className="mt-1 text-xs font-medium text-slate-800">{plainAiText(narrative.whatIsBlocked)}</p>
          </div>
          <div className="rounded border border-emerald-200 bg-emerald-50 p-2.5 sm:col-span-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-800">What happens next</p>
            <p className="mt-1 text-xs font-medium text-emerald-950">{plainAiText(narrative.whatHappensNext)}</p>
          </div>
        </div>
      ) : null}

      {conclusion ? (
        <>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <div className="rounded border border-slate-200 bg-white p-2.5">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                <Route className="h-3.5 w-3.5" aria-hidden />
                Suggested team
              </div>
              <p className="mt-1 text-xs font-medium text-slate-800">
                {humanLabel(conclusion.primary_department)}
              </p>
              <p className="mt-1 text-[11px] text-slate-600">
                {contributorDepartments.length ? `Also: ${contributorDepartments.map(humanLabel).join(", ")}` : "No other team needed"}
              </p>
            </div>
            <div className="rounded border border-slate-200 bg-white p-2.5">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                Before replying
              </div>
              <p className="mt-1 text-xs font-medium text-slate-800">{humanLabel(conclusion.reply_clearance)}</p>
              <p className="mt-1 text-[11px] text-slate-600">Nothing is sent until you send it.</p>
            </div>
          </div>

          {conclusion.draft_reply ? (
            <div className="mt-3 rounded border border-slate-200 bg-white p-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Suggested reply · not sent</p>
                <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={copyDraft}>
                  <Clipboard className="mr-1 h-3.5 w-3.5" aria-hidden />
                  Copy
                </Button>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-700">{conclusion.draft_reply}</p>
            </div>
          ) : null}

          {!isAssigned && communicationCase && showAcceptRouting ? (
            <div className="mt-3 rounded border border-slate-200 bg-white p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Which team should handle this?</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <label className="text-xs text-slate-700">
                  Team
                  <select
                    className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={team}
                    onChange={(event) => setTeam(event.target.value)}
                    disabled={!mayAcceptRouting || saving}
                  >
                    <option value="">Choose department</option>
                    {DEPARTMENTS.map((department) => (
                      <option key={department} value={department}>{humanLabel(department)}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-slate-700">
                  Due (tap the box to pick)
                  <input
                    type="datetime-local"
                    className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={dueAt}
                    onChange={(event) => setDueAt(event.target.value)}
                    disabled={!mayAcceptRouting || saving}
                  />
                </label>
              </div>
              <label className="mt-2 block text-xs text-slate-700">
                Next action
                <Textarea
                  className="mt-1 min-h-[72px] text-sm"
                  value={nextAction}
                  onChange={(event) => setNextAction(event.target.value)}
                  disabled={!mayAcceptRouting || saving}
                />
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={!mayAcceptRouting || saving || !team || !nextAction.trim() || !dueAt}
                  onClick={acceptRouting}
                >
                  {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden />}
                  Give to this team
                </Button>
                {!mayAcceptRouting && !authority.loading ? (
                  <span className="text-[11px] text-amber-800">You do not have permission to assign.</span>
                ) : null}
                <span className="text-[11px] text-slate-500">Set the due time yourself.</span>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {snapshot && communicationCase ? (
        <OperatorInboxPaymentProofReview
          caseId={communicationCase.id}
          packetId={packetId}
          onReload={() => reload(packetId)}
        />
      ) : null}

      {snapshot && communicationCase ? (
        <OperatorInboxCaseLifecycleActions
          packetId={packetId}
          snapshot={snapshot}
          aiDraftReply={conclusion?.draft_reply ?? ""}
          showAiConclusionDecision={showHumanAiDecision}
          onReload={() => reload(packetId)}
        />
      ) : null}

      {snapshot && communicationCase ? (
        <OperatorInboxCommercialLayers
          packetId={packetId}
          snapshot={snapshot}
          onReload={() => reload(packetId)}
        />
      ) : null}

      </details>

      {feedback ? <p className="mt-2 text-xs font-medium text-emerald-800">{feedback}</p> : null}
      {error ? <p className="mt-2 text-xs text-amber-900" role="alert">{error}</p> : null}
    </section>
  );
}
