import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { defaultCoreRpcClient, type CoreRpcClient } from "@/lib/core-contracts/coreRpc";
import { floorPackingOk, type Evidence, type FloorEvent } from "@/lib/core-contracts/floorEvidenceContract";

type Props = { issueId: string; client?: CoreRpcClient };
type State = "idle" | "loading" | Evidence<FloorEvent>;

/** A read-only on-demand view of Core's packing_ok evidence. No custody changes. */
export function PackingOkEvidence({ issueId, client }: Props) {
  // Remount the read state when the source identity or operator surface changes.
  return <PackingOkEvidenceRead key={issueId} issueId={issueId} client={client} />;
}

function PackingOkEvidenceRead({ issueId, client }: Props) {
  const [state, setState] = useState<State>("idle");
  const sequence = useRef(0);
  useEffect(() => () => { sequence.current += 1; }, []);
  const read = async () => {
    const request = ++sequence.current;
    setState("loading");
    const result = await floorPackingOk(client ?? defaultCoreRpcClient(), issueId);
    if (sequence.current === request) setState(result);
  };

  return (
    <div className="w-full space-y-1 text-xs" data-testid="packing-ok-evidence">
      <Button type="button" variant="ghost" size="sm" disabled={state === "loading"} onClick={() => void read()}>
        {state === "loading" ? "Checking Core…" : "Check Core packing evidence"}
      </Button>
      <div role="status" aria-live="polite">
        {typeof state !== "string" && (state.status === "found" ? (
          <div>
            <p>Core packing OK issued: {state.value.occurredAt}</p>
            <p>{state.value.acknowledgedAt ? "Core receipt acknowledged: " + state.value.acknowledgedAt : "Core receipt acknowledgement not evidenced."}</p>
          </div>
        ) : state.status === "not_evidenced" ? (
          <p>No Core packing evidence returned for this issue (missing evidence or restricted visibility).</p>
        ) : (
          <p>{state.failure === "unavailable" ? "Core packing evidence contract is not deployed here." : "Core packing evidence could not be verified."}</p>
        ))}
      </div>
    </div>
  );
}
