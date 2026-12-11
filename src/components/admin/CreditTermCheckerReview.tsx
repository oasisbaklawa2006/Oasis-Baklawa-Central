import { useEffect, useRef, useState } from "react";
import { defaultCoreRpcClient, type CoreRpcClient } from "@/lib/core-contracts/coreRpc";
import {
  describeCheckerBlocker,
  describeCreditTermsFailure,
  evaluateCheckerReview,
  listFinalInvoiceCreditTerms,
  type CreditTermProposal,
  type CreditTermsFailure,
} from "@/lib/core-contracts/finalInvoiceCreditTermsContract";

type State =
  | { status: "loading" }
  | { status: "ready"; proposals: readonly CreditTermProposal[]; truncated: boolean }
  | { status: "failed"; failure: CreditTermsFailure };

interface Props {
  companyId: string;
  /** The signed-in actor; used only to show independence from the maker. */
  actorId: string;
  /** Management role per the page's existing role gate. */
  isManagement: boolean;
  /** Bumped by the action center to force a fresh read. */
  refresh?: number;
  client?: CoreRpcClient;
}

/**
 * WA-05 checker visibility (read-only). Shows Core's credit-term proposals with maker, version and approval state so a
 * checker can see what is pending and whether they would be independent. It deliberately offers NO approve control: the
 * Core approval writer stays revoked until activation, and approval by typed proposal ID is never permitted.
 */
export function CreditTermCheckerReview({ companyId, actorId, isManagement, refresh = 0, client = defaultCoreRpcClient() }: Props) {
  const [state, setState] = useState<State>({ status: "loading" });
  const seq = useRef(0);

  useEffect(() => {
    const mine = ++seq.current;
    setState({ status: "loading" });
    void listFinalInvoiceCreditTerms(client, { companyId }).then(result => {
      if (mine !== seq.current) return;
      if (result.ok === false) setState({ status: "failed", failure: result.failure });
      else setState({ status: "ready", proposals: result.proposals, truncated: result.truncated });
    });
    return () => { seq.current += 1; };
  }, [client, companyId, actorId, refresh]);

  return <div className="space-y-2" data-testid="credit-term-checker-review">
    <p role="status" className="text-xs text-muted-foreground" data-testid="credit-term-approval-held">
      Independent credit-term approval is held: Core's approval writer is not granted in this environment. This list is visibility only. No manual proposal-ID approval or inferred credit sanction is permitted.
    </p>
    {state.status === "loading" && <p className="text-xs text-muted-foreground" data-testid="credit-term-loading">Loading credit-term proposals…</p>}
    {state.status === "failed" && <p className="text-xs text-muted-foreground" role="status" data-testid="credit-term-read-failed">{describeCreditTermsFailure(state.failure)}</p>}
    {state.status === "ready" && state.proposals.length === 0 && <p className="text-xs text-muted-foreground" data-testid="credit-term-empty">No credit-term proposals recorded for this company.</p>}
    {state.status === "ready" && state.proposals.map(p => {
      const review = evaluateCheckerReview(p, { actorId, isManagement });
      const mine = p.proposedBy.toLowerCase() === actorId.toLowerCase();
      return <div key={p.proposalId} className="rounded-md border p-2 text-sm space-y-1" data-testid="credit-term-proposal" data-state={p.approvalState} data-current={p.isCurrent ? "true" : "false"}>
        <p className="font-medium">{p.invoiceNumber} · version {p.version} · {p.creditDays} days</p>
        <p className="text-xs text-muted-foreground">
          Proposed by {mine ? "you" : `staff ${p.proposedBy.slice(0, 8)}`} on {p.proposedAt} · {p.approvalState === "approved" ? "approved" : "pending"} · {p.isCurrent ? "current" : "superseded or not current"}
        </p>
        {p.proposalReason && <p className="text-xs">Reason: {p.proposalReason}</p>}
        <p className="text-xs" data-testid="credit-term-review-result">
          {review.reviewable ? "Eligible for independent check once Core approval is activated." : review.blockers.map(describeCheckerBlocker).join(" · ")}
        </p>
      </div>;
    })}
    {state.status === "ready" && state.truncated && <p className="text-xs text-muted-foreground" data-testid="credit-term-truncated">Showing the first proposals only; more exist than this view reads.</p>}
  </div>;
}
