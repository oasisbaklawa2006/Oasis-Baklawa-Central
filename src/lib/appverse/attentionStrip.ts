/**
 * Attention strip ranking + session-recall bucketing (H01-H08, K01-K06).
 *
 * This is a presentation-layer triage surface over existing governed
 * workflows (finance hold/payment evidence, production blocker,
 * stock/reservation risk, packing/dispatch/gate exception, WhatsApp/support
 * SLA, routine follow-up). It never invents status, ownership, or SLA state
 * -- those come from the record's own authority; this module only ranks and
 * session-buckets what it is given.
 */

export type AttentionItemKind =
  | "finance_hold"
  | "payment_evidence"
  | "production_blocker"
  | "stock_reservation_risk"
  | "packing_exception"
  | "dispatch_exception"
  | "gate_exception"
  | "whatsapp_support_sla"
  | "routine_followup";

export interface AttentionPrimaryAction {
  label: string;
  /** In-app route or governed-workflow action id. Never a raw mutation. */
  to: string;
}

export interface AttentionItem {
  id: string;
  kind: AttentionItemKind;
  recordLabel: string;
  reason: string;
  /** The actor accountable for this item right now, per its own workflow state. */
  accountableOwnerId: string;
  accountableOwnerLabel: string;
  /** True only when the item's own workflow state is an unconditional hard stop. */
  hardStop: boolean;
  /** True only when the record's own SLA has already been breached. */
  slaBreached: boolean;
  /** ISO 8601, or null if the record carries no due time. */
  dueAt: string | null;
  /** ISO 8601 when the record entered its current actionable state. */
  openedAt: string;
  /**
   * Core's ops_triage_items.id for this item, when a Core producer has registered it (Core PR #680). Only items that
   * carry it can have a persistent, cross-device snooze; all others stay session-only.
   */
  triageItemId?: string;
  /** True when this item became visible to the current actor since their last check. */
  newlyAssigned: boolean;
  /** Keeps a place among the visible cards even when more urgent items fill the strip. */
  pinned?: boolean;
  primaryAction: AttentionPrimaryAction | null;
  /**
   * Present only for "Waiting on Others" items: who currently holds it and
   * since when, so the strip can show owner + wait age without altering the
   * record's own owner/status.
   */
  waitingOn?: { ownerId: string; ownerLabel: string; sinceIso: string };
}

type RankTier = 0 | 1 | 2 | 3 | 4;

/** hard stop -> breached SLA -> due or at risk -> newly assigned -> routine */
function rankTier(item: AttentionItem, now: number): RankTier {
  if (item.hardStop) return 0;
  if (item.slaBreached) return 1;
  if (item.dueAt !== null && new Date(item.dueAt).getTime() <= now) return 2;
  if (item.newlyAssigned) return 3;
  return 4;
}

const DUE_SOON_WINDOW_MS = 4 * 60 * 60 * 1000;

/** "due or at risk" also covers items approaching their due time, not only overdue ones. */
function isDueOrAtRisk(item: AttentionItem, now: number): boolean {
  if (item.dueAt === null) return false;
  const dueMs = new Date(item.dueAt).getTime();
  return dueMs <= now + DUE_SOON_WINDOW_MS;
}

function rankTierWithAtRisk(item: AttentionItem, now: number): RankTier {
  if (item.hardStop) return 0;
  if (item.slaBreached) return 1;
  if (isDueOrAtRisk(item, now)) return 2;
  if (item.newlyAssigned) return 3;
  return 4;
}

/**
 * Sort by tier, then (within a tier) earliest due time first (items with no
 * due time sort after items that have one), then oldest opened time first,
 * then stable record id -- so re-ranking on refresh never reorders two
 * otherwise-identical items.
 */
export function rankAttentionItems(items: AttentionItem[], now: number = Date.now()): AttentionItem[] {
  return [...items].sort((a, b) => {
    const tierA = rankTierWithAtRisk(a, now);
    const tierB = rankTierWithAtRisk(b, now);
    if (tierA !== tierB) return tierA - tierB;

    const dueA = a.dueAt !== null ? new Date(a.dueAt).getTime() : Number.POSITIVE_INFINITY;
    const dueB = b.dueAt !== null ? new Date(b.dueAt).getTime() : Number.POSITIVE_INFINITY;
    if (dueA !== dueB) return dueA - dueB;

    const openedA = new Date(a.openedAt).getTime();
    const openedB = new Date(b.openedAt).getTime();
    if (openedA !== openedB) return openedA - openedB;

    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** Hard stops and breached SLAs may never be session-skipped out of view. */
export function canSkipForSession(item: AttentionItem): boolean {
  return !item.hardStop && !item.slaBreached;
}

export interface AttentionBuckets {
  needsYouNow: AttentionItem[];
  waitingOnOthers: AttentionItem[];
  deferredRecall: AttentionItem[];
}

/**
 * Buckets a ranked item list into the three K-series groups.
 * `skippedIds` is the per-actor, session-only Skip set (never persisted
 * against the record itself). Hard stops/breached SLAs are force-included
 * in Needs You Now even if present in `skippedIds` -- Skip never hides them.
 */
export function bucketAttentionItems(
  items: AttentionItem[],
  skippedIds: ReadonlySet<string>,
  now: number = Date.now(),
): AttentionBuckets {
  const ranked = rankAttentionItems(items, now);
  const needsYouNow: AttentionItem[] = [];
  const waitingOnOthers: AttentionItem[] = [];
  const deferredRecall: AttentionItem[] = [];

  for (const item of ranked) {
    const forcedVisible = item.hardStop || item.slaBreached;
    const isSkipped = skippedIds.has(item.id) && canSkipForSession(item);

    if (isSkipped && !forcedVisible) {
      deferredRecall.push(item);
      continue;
    }
    if (item.waitingOn) {
      waitingOnOthers.push(item);
      continue;
    }
    needsYouNow.push(item);
  }

  return { needsYouNow, waitingOnOthers, deferredRecall };
}

export interface DeltaBriefingInput {
  previousSnapshot: ReadonlyMap<string, AttentionItem>;
  currentItems: AttentionItem[];
}

export interface DeltaBriefing {
  movedOrChanged: AttentionItem[];
  newlyStalled: AttentionItem[];
  needsDecision: AttentionItem[];
}

/** "Since You Last Checked": what moved, what stalled past SLA, what needs a decision. */
export function computeDeltaBriefing({ previousSnapshot, currentItems }: DeltaBriefingInput): DeltaBriefing {
  const movedOrChanged: AttentionItem[] = [];
  const newlyStalled: AttentionItem[] = [];
  const needsDecision: AttentionItem[] = [];

  for (const item of currentItems) {
    const previous = previousSnapshot.get(item.id);
    if (!previous) {
      movedOrChanged.push(item);
    } else if (
      previous.hardStop !== item.hardStop ||
      previous.slaBreached !== item.slaBreached ||
      previous.accountableOwnerId !== item.accountableOwnerId
    ) {
      movedOrChanged.push(item);
    }

    if (item.slaBreached && !(previous?.slaBreached ?? false)) {
      newlyStalled.push(item);
    }

    if (item.hardStop || item.slaBreached) {
      needsDecision.push(item);
    }
  }

  return { movedOrChanged, newlyStalled, needsDecision };
}
