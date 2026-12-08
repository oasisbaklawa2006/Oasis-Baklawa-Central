import { describe, expect, it } from "vitest";
import {
  bucketAttentionItems,
  canSkipForSession,
  computeDeltaBriefing,
  rankAttentionItems,
  type AttentionItem,
} from "../attentionStrip";

const NOW = new Date("2026-12-08T12:00:00.000Z").getTime();

function item(overrides: Partial<AttentionItem> & { id: string }): AttentionItem {
  return {
    kind: "routine_followup",
    recordLabel: overrides.id,
    reason: "test reason",
    accountableOwnerId: "owner-1",
    accountableOwnerLabel: "Owner One",
    hardStop: false,
    slaBreached: false,
    dueAt: null,
    openedAt: "2026-12-01T00:00:00.000Z",
    newlyAssigned: false,
    primaryAction: null,
    ...overrides,
  };
}

describe("rankAttentionItems", () => {
  it("orders hard stop above breached SLA above due/at-risk above newly assigned above routine", () => {
    const routine = item({ id: "routine" });
    const newlyAssigned = item({ id: "newly-assigned", newlyAssigned: true });
    const dueNow = item({ id: "due-now", dueAt: "2026-12-08T11:00:00.000Z" });
    const slaBreached = item({ id: "sla-breached", slaBreached: true });
    const hardStop = item({ id: "hard-stop", hardStop: true });

    const ranked = rankAttentionItems(
      [routine, newlyAssigned, dueNow, slaBreached, hardStop],
      NOW,
    );

    expect(ranked.map((i) => i.id)).toEqual([
      "hard-stop",
      "sla-breached",
      "due-now",
      "newly-assigned",
      "routine",
    ]);
  });

  it("treats an item due within the at-risk window as due-or-at-risk, not routine", () => {
    const atRisk = item({ id: "at-risk", dueAt: "2026-12-08T14:00:00.000Z" }); // +2h, inside 4h window
    const farOut = item({ id: "far-out", dueAt: "2026-12-09T00:00:00.000Z" }); // +12h, outside window
    const routine = item({ id: "routine" });

    const ranked = rankAttentionItems([farOut, routine, atRisk], NOW);
    expect(ranked.map((i) => i.id)).toEqual(["at-risk", "far-out", "routine"]);
  });

  it("tie-breaks within a tier by earliest due time, then oldest opened time, then stable id", () => {
    const a = item({ id: "b-item", slaBreached: true, dueAt: "2026-12-08T13:00:00.000Z", openedAt: "2026-12-02T00:00:00.000Z" });
    const b = item({ id: "a-item", slaBreached: true, dueAt: "2026-12-08T13:00:00.000Z", openedAt: "2026-12-02T00:00:00.000Z" });
    const c = item({ id: "c-item", slaBreached: true, dueAt: "2026-12-08T13:00:00.000Z", openedAt: "2026-12-01T00:00:00.000Z" });
    const d = item({ id: "d-item", slaBreached: true, dueAt: "2026-12-08T10:00:00.000Z", openedAt: "2026-12-03T00:00:00.000Z" });

    const ranked = rankAttentionItems([a, b, c, d], NOW);
    // d has the earliest due time -> first.
    // then c (same due time as a/b but older opened time) -> next.
    // then a/b tie on due+opened -> stable id order (a-item < b-item).
    expect(ranked.map((i) => i.id)).toEqual(["d-item", "c-item", "a-item", "b-item"]);
  });

  it("sorts no-due-time items after items with a due time, within the same tier", () => {
    const noDue = item({ id: "no-due", newlyAssigned: true, dueAt: null });
    const withDue = item({ id: "with-due", newlyAssigned: true, dueAt: "2026-12-09T00:00:00.000Z" });

    const ranked = rankAttentionItems([noDue, withDue], NOW);
    expect(ranked.map((i) => i.id)).toEqual(["with-due", "no-due"]);
  });

  it("is a pure function: ranking twice over the same input yields the same order", () => {
    const items = [
      item({ id: "x", hardStop: true }),
      item({ id: "y", slaBreached: true }),
      item({ id: "z" }),
    ];
    expect(rankAttentionItems(items, NOW).map((i) => i.id)).toEqual(
      rankAttentionItems(items, NOW).map((i) => i.id),
    );
  });
});

describe("canSkipForSession", () => {
  it("never allows skipping a hard stop", () => {
    expect(canSkipForSession(item({ id: "a", hardStop: true }))).toBe(false);
  });

  it("never allows skipping a breached SLA", () => {
    expect(canSkipForSession(item({ id: "a", slaBreached: true }))).toBe(false);
  });

  it("allows skipping a routine or newly-assigned item", () => {
    expect(canSkipForSession(item({ id: "a" }))).toBe(true);
    expect(canSkipForSession(item({ id: "a", newlyAssigned: true }))).toBe(true);
  });
});

describe("bucketAttentionItems", () => {
  it("keeps hard stops and breached SLAs in Needs You Now even if session-skipped", () => {
    const hardStop = item({ id: "hard-stop", hardStop: true });
    const slaBreached = item({ id: "sla-breached", slaBreached: true });
    const skipped = new Set(["hard-stop", "sla-breached"]);

    const buckets = bucketAttentionItems([hardStop, slaBreached], skipped, NOW);

    expect(buckets.needsYouNow.map((i) => i.id)).toEqual(["hard-stop", "sla-breached"]);
    expect(buckets.deferredRecall).toHaveLength(0);
  });

  it("moves a session-skipped routine item to Deferred/Recall without altering it", () => {
    const routine = item({ id: "routine" });
    const buckets = bucketAttentionItems([routine], new Set(["routine"]), NOW);

    expect(buckets.deferredRecall.map((i) => i.id)).toEqual(["routine"]);
    expect(buckets.needsYouNow).toHaveLength(0);
    // Unaltered: same object reference, no mutated fields.
    expect(buckets.deferredRecall[0]).toBe(routine);
  });

  it("routes items with a waitingOn holder into Waiting on Others, showing owner + wait age source data", () => {
    const waiting = item({
      id: "waiting",
      waitingOn: { ownerId: "finance-1", ownerLabel: "Finance Reviewer", sinceIso: "2026-12-07T00:00:00.000Z" },
    });
    const buckets = bucketAttentionItems([waiting], new Set(), NOW);

    expect(buckets.waitingOnOthers).toHaveLength(1);
    expect(buckets.waitingOnOthers[0].waitingOn?.ownerLabel).toBe("Finance Reviewer");
    expect(buckets.needsYouNow).toHaveLength(0);
  });

  it("keeps a hard stop visible in Waiting on Others (not hidden in Deferred/Recall) when someone else holds it", () => {
    const hardStop = item({ id: "hard-stop", hardStop: true, waitingOn: { ownerId: "x", ownerLabel: "X", sinceIso: "2026-12-07T00:00:00.000Z" } });
    const buckets = bucketAttentionItems([hardStop], new Set(["hard-stop"]), NOW);
    // forcedVisible defeats the skip (never lands in deferredRecall); waitingOn still
    // determines which visible bucket it surfaces in, since someone else must act.
    expect(buckets.deferredRecall).toHaveLength(0);
    expect(buckets.waitingOnOthers.map((i) => i.id)).toEqual(["hard-stop"]);
  });
});

describe("computeDeltaBriefing", () => {
  it("reports a brand-new item as moved/changed", () => {
    const current = item({ id: "new-1" });
    const briefing = computeDeltaBriefing({ previousSnapshot: new Map(), currentItems: [current] });
    expect(briefing.movedOrChanged.map((i) => i.id)).toEqual(["new-1"]);
  });

  it("reports an item that newly breached its SLA since last check", () => {
    const previous = item({ id: "a", slaBreached: false });
    const current = item({ id: "a", slaBreached: true });
    const briefing = computeDeltaBriefing({
      previousSnapshot: new Map([["a", previous]]),
      currentItems: [current],
    });
    expect(briefing.newlyStalled.map((i) => i.id)).toEqual(["a"]);
    expect(briefing.needsDecision.map((i) => i.id)).toEqual(["a"]);
  });

  it("does not report an unchanged item as moved", () => {
    const previous = item({ id: "a" });
    const current = item({ id: "a" });
    const briefing = computeDeltaBriefing({
      previousSnapshot: new Map([["a", previous]]),
      currentItems: [current],
    });
    expect(briefing.movedOrChanged).toHaveLength(0);
  });

  it("reports an ownership change as moved/changed", () => {
    const previous = item({ id: "a", accountableOwnerId: "owner-1" });
    const current = item({ id: "a", accountableOwnerId: "owner-2" });
    const briefing = computeDeltaBriefing({
      previousSnapshot: new Map([["a", previous]]),
      currentItems: [current],
    });
    expect(briefing.movedOrChanged.map((i) => i.id)).toEqual(["a"]);
  });
});
