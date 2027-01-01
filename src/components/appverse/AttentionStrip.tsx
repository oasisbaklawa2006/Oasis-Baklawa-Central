import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Inbox, RotateCcw } from "lucide-react";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useAppverseShellContainer } from "./AppverseShellContainer";
import type { TriageSnoozeController } from "@/hooks/useTriageSnoozes";
import { describeTriageFailure, describeTriageRecallFailure } from "@/lib/core-contracts/triageSnoozeContract";

/** The strip shows at most this many Needs You Now cards at once (3-5, per the design pack). */
const STRIP_MAX_CARDS = 5;

interface AttentionStripProps {
  items: AttentionItem[];
  /** Snapshot from the previous load, for the Delta Briefing. Omit on first load. */
  previousSnapshot?: ReadonlyMap<string, AttentionItem>;
  /** H02: still fetching the underlying domains. Renders a skeleton instead of the strip. */
  isLoading?: boolean;
  /**
   * H04: one or more domains failed to load. `items` may still hold whatever
   * domains succeeded, so the strip renders them alongside this warning
   * rather than hiding everything behind the failure.
   */
  unavailableReason?: string | null;
  onRetry?: () => void;
  /**
   * Server-owned snoozes (Core PR #680). Applies only to items carrying `triageItemId`; every other item keeps the
   * session-only Skip. Omit to keep the previous, fully session-only behaviour.
   */
  triage?: TriageSnoozeController;
}

/**
 * H01 (Executive overview attention strip) + the K01-K06 priority/recall
 * surfaces: "Needs You Now", "Waiting on Others" (owner + wait age),
 * session-only Skip into the Recall drawer (K03/K04), and the "Since You
 * Last Checked" Delta Briefing. Purely a presentation layer over
 * src/lib/appverse/attentionStrip.ts -- it fetches nothing itself and
 * invents no status/owner/SLA state.
 */
export default function AttentionStrip({
  items,
  previousSnapshot,
  isLoading = false,
  unavailableReason = null,
  onRetry,
  triage,
}: AttentionStripProps) {
  const [skippedIds, setSkippedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [recallOpen, setRecallOpen] = useState(false);
  const shellContainer = useAppverseShellContainer();

  // Items whose Core triage record is currently snoozed for this actor are deferred exactly like a session skip.
  // bucketAttentionItems still force-shows hard stops and breached SLAs, so a stale or foreign snooze never hides them.
  const effectiveSkippedIds = useMemo(() => {
    if (!triage || triage.snoozedUntilByItemId.size === 0) return skippedIds;
    const next = new Set(skippedIds);
    for (const item of items) {
      const until = item.triageItemId ? triage.snoozedUntilByItemId.get(item.triageItemId) : undefined;
      if (until && Date.parse(until) > Date.now()) next.add(item.id);
    }
    return next;
  }, [items, skippedIds, triage]);
  const buckets = useMemo(() => bucketAttentionItems(items, effectiveSkippedIds), [items, effectiveSkippedIds]);
  const persistentIds = useMemo(
    () => new Set(items.filter((i) => i.triageItemId && triage && triage.status !== "unavailable").map((i) => i.id)),
    [items, triage],
  );
  const delta = useMemo(
    () => (previousSnapshot ? computeDeltaBriefing({ previousSnapshot, currentItems: items }) : null),
    [previousSnapshot, items],
  );

  const skipForSession = (id: string) => {
    setSkippedIds((prev) => new Set(prev).add(id));
  };

  const handleSkip = (id: string) => {
    const target = items.find((i) => i.id === id);
    if (!target || !canSkipForSession(target)) return;
    if (triage && target.triageItemId && triage.status !== "unavailable") {
      void triage.snooze(target.triageItemId).then((result) => {
        if (result.ok === false) {
          toast.error(describeTriageFailure(result.failure));
          // Core refused (hard stop / not owner / resolved): the item stays visible. Only "not deployed" degrades to a session skip.
          if (result.failure === "unavailable") skipForSession(id);
        }
      });
      return;
    }
    skipForSession(id);
  };

  const handleRestore = (id: string) => {
    const target = items.find((i) => i.id === id);
    if (triage && target?.triageItemId && triage.snoozedUntilByItemId.has(target.triageItemId)) {
      void triage.recall(target.triageItemId).then((result) => {
        if (result.ok === false) toast.error(describeTriageRecallFailure(result.failure));
      });
    }
    setSkippedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const strip = buckets.needsYouNow.slice(0, STRIP_MAX_CARDS);
  const cutPinned = buckets.needsYouNow.slice(STRIP_MAX_CARDS).filter((i) => i.pinned);
  if (cutPinned.length > 0) strip.splice(-cutPinned.length, cutPinned.length, ...cutPinned);

  if (isLoading) {
    return (
      <section aria-label="Attention strip" aria-busy="true" className="space-y-4" data-testid="attention-strip-loading">
        <Skeleton className="h-4 w-48" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-32 rounded-2xl" />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Attention strip" className="space-y-4">
      {unavailableReason && (
        <Alert variant="destructive" data-testid="attention-strip-unavailable">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Some priorities couldn&apos;t load</AlertTitle>
          <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span>{unavailableReason}</span>
            {onRetry && (
              <Button variant="outline" size="sm" onClick={onRetry} className="self-start sm:self-auto">
                Retry
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {triage?.status === "read_error" && (
        <Alert variant="destructive" data-testid="triage-snooze-read-error">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Saved snoozes could not be loaded</AlertTitle>
          <AlertDescription>Showing the last confirmed, unexpired saved snoozes if available. Their current state is unconfirmed. Hard stops and breached SLAs remain visible.</AlertDescription>
        </Alert>
      )}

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
          <SheetContent data-testid="recall-drawer" container={shellContainer}>
            <SheetHeader>
              <SheetTitle>Deferred &amp; Recall</SheetTitle>
              <SheetDescription>
                Items you skipped. Snoozes saved to your account (up to 24 hours) follow you across sign-ins and devices; the rest last for this session only. Their status, owner, and SLA are unchanged.
              </SheetDescription>
            </SheetHeader>
            <div className="mt-4 space-y-3">
              {triage?.status === "read_error" && (
                <p className="text-sm text-muted-foreground" data-testid="recall-stale-notice">Saved snoozes are last-known results, not a confirmed current list.</p>
              )}
              {buckets.deferredRecall.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground" data-testid="recall-empty">
                  <Inbox className="h-6 w-6" aria-hidden="true" />
                  {triage?.status === "read_error" ? "Saved snoozes could not be confirmed." : "Nothing deferred right now."}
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
              skipLabel={persistentIds.has(item.id) ? "Snooze (saved to your account)" : undefined}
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
