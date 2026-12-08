import { useMemo, useState } from "react";
import { Inbox, RotateCcw } from "lucide-react";
import {
  bucketAttentionItems,
  canSkipForSession,
  computeDeltaBriefing,
  type AttentionItem,
} from "@/lib/appverse/attentionStrip";
import AttentionStripCard from "./AttentionStripCard";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";

/** The strip shows at most this many Needs You Now cards at once (3-5, per the design pack). */
const STRIP_MAX_CARDS = 5;

interface AttentionStripProps {
  items: AttentionItem[];
  /** Snapshot from the previous load, for the Delta Briefing. Omit on first load. */
  previousSnapshot?: ReadonlyMap<string, AttentionItem>;
}

/**
 * H01 (Executive overview attention strip) + the K01-K06 priority/recall
 * surfaces: "Needs You Now", "Waiting on Others" (owner + wait age),
 * session-only Skip into the Recall drawer (K03/K04), and the "Since You
 * Last Checked" Delta Briefing. Purely a presentation layer over
 * src/lib/appverse/attentionStrip.ts -- it fetches nothing itself and
 * invents no status/owner/SLA state.
 */
export default function AttentionStrip({ items, previousSnapshot }: AttentionStripProps) {
  const [skippedIds, setSkippedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [recallOpen, setRecallOpen] = useState(false);

  const buckets = useMemo(() => bucketAttentionItems(items, skippedIds), [items, skippedIds]);
  const delta = useMemo(
    () => (previousSnapshot ? computeDeltaBriefing({ previousSnapshot, currentItems: items }) : null),
    [previousSnapshot, items],
  );

  const handleSkip = (id: string) => {
    setSkippedIds((prev) => new Set(prev).add(id));
  };

  const handleRestore = (id: string) => {
    setSkippedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const strip = buckets.needsYouNow.slice(0, STRIP_MAX_CARDS);

  return (
    <section aria-label="Attention strip" className="space-y-4">
      {delta && (delta.movedOrChanged.length > 0 || delta.newlyStalled.length > 0) && (
        <p className="eyebrow">
          Since you last checked: {delta.movedOrChanged.length} moved
          {delta.newlyStalled.length > 0 ? `, ${delta.newlyStalled.length} newly stalled past SLA` : ""}
          {delta.needsDecision.length > 0 ? `, ${delta.needsDecision.length} need a decision` : ""}.
        </p>
      )}

      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-foreground">Needs You Now</h2>
        <Sheet open={recallOpen} onOpenChange={setRecallOpen}>
          <SheetTrigger asChild>
            <Button variant="outline" size="sm" className="gap-1.5">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Recall
              {buckets.deferredRecall.length > 0 && (
                <span className="tabular-nums">({buckets.deferredRecall.length})</span>
              )}
            </Button>
          </SheetTrigger>
          <SheetContent data-testid="recall-drawer">
            <SheetHeader>
              <SheetTitle>Deferred &amp; Recall</SheetTitle>
              <SheetDescription>
                Items you skipped for this session only. Their status, owner, and SLA are unchanged.
              </SheetDescription>
            </SheetHeader>
            <div className="mt-4 space-y-3">
              {buckets.deferredRecall.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground" data-testid="recall-empty">
                  <Inbox className="h-6 w-6" aria-hidden="true" />
                  Nothing deferred right now.
                </div>
              ) : (
                buckets.deferredRecall.map((item) => (
                  <AttentionStripCard key={item.id} item={item} variant="deferred" onRestore={handleRestore} />
                ))
              )}
            </div>
          </SheetContent>
        </Sheet>
      </div>

      {strip.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          Nothing needs you right now.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {strip.map((item) => (
            <AttentionStripCard
              key={item.id}
              item={item}
              variant="needs-you-now"
              canSkip={canSkipForSession(item)}
              onSkip={handleSkip}
            />
          ))}
        </div>
      )}

      {buckets.waitingOnOthers.length > 0 && (
        <div>
          <h3 className="eyebrow mb-2">Waiting on Others</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {buckets.waitingOnOthers.map((item) => (
              <AttentionStripCard key={item.id} item={item} variant="waiting-on-others" />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
