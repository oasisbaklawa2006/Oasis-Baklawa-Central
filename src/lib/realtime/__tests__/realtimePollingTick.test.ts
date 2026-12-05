import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRealtimeSubscriptionController } from "../realtimeSubscriptionController";

/**
 * Polling-fallback tick accounting: at most one polling snapshot in flight per controller, a hung one is abandoned for
 * accounting after max(60 s, 2 x interval), and none of it changes the status machine or what consumers observe.
 * (The standards suite pins the status/ordering contract and is unchanged.)
 */

const INTERVAL = 30_000;

function make(snapshot: () => Promise<void>, onStatusChange?: (s: string) => void) {
  return createRealtimeSubscriptionController({
    domain: "orders",
    scope: { type: "global_staff" },
    changes: [],
    snapshot,
    onStatusChange,
    pollingFallbackMs: INTERVAL,
    pollingOnly: true,
    channelAdapter: { subscribe: () => { throw new Error("polling only"); } },
  } as never);
}

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("polling fallback tick accounting", () => {
  it("polls every interval when snapshots settle (unchanged behaviour)", async () => {
    const snapshot = vi.fn(async () => undefined);
    const c = make(snapshot);
    await c.start(); // initial snapshot
    expect(snapshot).toHaveBeenCalledTimes(1);
    await advance(INTERVAL);
    expect(snapshot).toHaveBeenCalledTimes(2);
    await advance(INTERVAL * 2);
    expect(snapshot).toHaveBeenCalledTimes(4);
    c.stop();
  });

  it("keeps polling after a rejected snapshot, with no status change", async () => {
    const statuses: string[] = [];
    let n = 0;
    const snapshot = vi.fn(async () => {
      n += 1;
      if (n > 1) throw new Error("boom");
    });
    const c = make(snapshot, (s) => statuses.push(s));
    await c.start();
    const before = [...statuses];
    await advance(INTERVAL * 3);
    expect(snapshot).toHaveBeenCalledTimes(4);
    expect(statuses).toEqual(before);
    c.stop();
  });

  it("never stacks: a snapshot that is still pending is not joined by another tick", async () => {
    let n = 0;
    const snapshot = vi.fn(() => (++n === 1 ? Promise.resolve() : new Promise<void>(() => {})));
    const c = make(snapshot);
    await c.start();
    await advance(INTERVAL); // tick 1 (hangs)
    expect(snapshot).toHaveBeenCalledTimes(2);
    await advance(INTERVAL); // tick 2 skipped while tick 1 is pending
    expect(snapshot).toHaveBeenCalledTimes(2);
    c.stop();
  });

  it("a hung snapshot is abandoned after max(60 s, 2 x interval) and polling resumes", async () => {
    let n = 0;
    const snapshot = vi.fn(() => (++n === 2 ? new Promise<void>(() => {}) : Promise.resolve()));
    const c = make(snapshot);
    await c.start();
    await advance(INTERVAL); // tick 1 starts and hangs (call #2) at t=30 s
    await advance(INTERVAL * 2 - 1_000); // up to t=89 s: still pending (deadline 60 s from t=30 s)
    expect(snapshot).toHaveBeenCalledTimes(2);
    await advance(INTERVAL); // t=119 s: abandoned at t=90 s, next tick at t=120 s not yet
    await advance(1_000);
    expect(snapshot.mock.calls.length).toBeGreaterThanOrEqual(3);
    c.stop();
  });

  it("a snapshot that throws synchronously does not wedge the ticker", async () => {
    let n = 0;
    const snapshot = vi.fn((): Promise<void> => {
      if (++n === 2) throw new Error("sync");
      return Promise.resolve();
    });
    const c = make(snapshot);
    await c.start();
    await advance(INTERVAL);
    await advance(INTERVAL);
    expect(snapshot).toHaveBeenCalledTimes(3);
    c.stop();
  });

  it("stop() clears the ticker and a late settle after restart cannot release the new tick", async () => {
    let releaseOld: () => void = () => {};
    let n = 0;
    const snapshot = vi.fn(() => {
      n += 1;
      if (n === 2) return new Promise<void>((resolve) => { releaseOld = resolve; });
      if (n === 4) return new Promise<void>(() => {});
      return Promise.resolve();
    });
    const c = make(snapshot);
    await c.start();
    await advance(INTERVAL); // tick (call #2) pending
    c.stop();
    expect(c.isPollingFallbackActive()).toBe(false);
    await c.start(); // call #3 resolves
    await advance(INTERVAL); // tick (call #4) hangs and owns the slot
    releaseOld(); // the OLD tick settles late: must not free the new tick's slot
    await advance(0);
    await advance(INTERVAL);
    expect(snapshot).toHaveBeenCalledTimes(4); // still skipped
    c.stop();
  });
});
