import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { CatalogueApprovalOutcome, CatalogueDraftView } from "@/lib/catalogue-approval";

/** The mark AI Studio and Core put on price and minimum-order drafts made by a menu upload. */
const MENU_IMPORT_NOTE = "From menu import";

const isImported = (draft: CatalogueDraftView) =>
  (draft.kind === "pricing" || draft.kind === "moq") && draft.notes === MENU_IMPORT_NOTE;

/**
 * Approves the menu upload's drafts one after another, after one confirmation. Drafts from anywhere else
 * stay for individual review.
 */
export function ApproveAllImported({
  drafts,
  nameOf,
  approve,
  onDone,
}: {
  drafts: CatalogueDraftView[];
  nameOf: (draft: CatalogueDraftView) => string;
  approve: (draftId: string) => Promise<CatalogueApprovalOutcome>;
  onDone: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failures, setFailures] = useState<string[]>([]);
  const imported = drafts.filter(isImported);

  async function run() {
    const failed: string[] = [];
    setConfirming(false);
    for (const [index, draft] of imported.entries()) {
      setProgress({ done: index, total: imported.length });
      try {
        const outcome = await approve(draft.draftId);
        if (!outcome.success) failed.push(`${nameOf(draft)}: ${outcome.message}`);
      } catch {
        failed.push(`${nameOf(draft)}: no answer, so check it before approving again`);
      }
    }
    setFailures(failed);
    await onDone();
    setProgress(null);
  }

  if (imported.length === 0 && failures.length === 0 && !progress) return null;
  return (
    <div className="mb-3 space-y-2 rounded-md border p-3 text-sm">
      {progress ? (
        <p role="status">
          Approving {progress.done + 1} of {progress.total}. Keep this tab open.
        </p>
      ) : confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <span>Approve all {imported.length} from the menu upload now?</span>
          <Button size="sm" onClick={() => { void run(); }}>
            Yes, approve {imported.length}
          </Button>
          <Button size="sm" variant="outline" onClick={() => { setConfirming(false); }}>
            Not now
          </Button>
        </div>
      ) : (
        imported.length > 0 && (
          <Button size="sm" onClick={() => { setConfirming(true); }}>
            Approve all {imported.length} from the menu upload
          </Button>
        )
      )}
      {failures.length > 0 && (
        <div role="alert">
          <p className="font-medium">{failures.length} not approved:</p>
          <ul className="list-disc pl-5">
            {failures.map((failure) => (
              <li key={failure}>{failure}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
