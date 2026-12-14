import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRealtimeSubscriptionController } from "../realtimeSubscriptionController";

/**
 * Polling fallback cancels overdue requests and permits one bounded recovery attempt.
 * Non-cooperative requests cannot accumulate without bound; the normal status machine is unchanged.
 * (The standards suite pins the status/ordering contract and is unchanged.)
 */

const INTERVAL = 30_000;

function make(snapshot: (signal?: AbortSignal) => Promise<void>, onStatusChange?: (s: string) => void) {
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

  it("aborts a cooperative hung transport and resumes only after settlement", async () => {
    let n = 0;
    let activeSignal: AbortSignal | undefined;
    const snapshot = vi.fn((signal?: AbortSignal) => {
      if (++n !== 2) return Promise.resolve();
      activeSignal = signal;
      return new Promise<void>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    });
    const c = make(snapshot);
    await c.start();
    await advance(INTERVAL);
    await advance(INTERVAL * 2 - 1);
    expect(activeSignal?.aborted).toBe(false);
    expect(snapshot).toHaveBeenCalledTimes(2);
    await advance(INTERVAL + 1);
    expect(activeSignal?.aborted).toBe(true);
    expect(snapshot.mock.calls.length).toBeGreaterThanOrEqual(3);
    c.stop();
  });

  it("permits one bounded recovery attempt when the transport ignores abort", async () => {
    let n = 0;
    const signals: AbortSignal[] = [];
    const snapshot = vi.fn((nextSignal?: AbortSignal) => {
      if (++n === 1) return Promise.resolve();
      if (nextSignal) signals.push(nextSignal);
      return new Promise<void>(() => {});
    });
    const c = make(snapshot);
    await c.start();
    await advance(INTERVAL * 10);
    expect(signals).toHaveLength(2);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    expect(snapshot).toHaveBeenCalledTimes(3);
    c.stop();
  });

  it("recovers when an older abandoned transport settles after both deadlines", async () => {
    let releaseFirst: () => void = () => {};
    const signals: AbortSignal[] = [];
    let calls = 0;
    const snapshot = vi.fn((signal?: AbortSignal) => {
      calls++;
      if (calls === 1) return Promise.resolve();
      if (signal) signals.push(signal);
      return new Promise<void>((resolve) => {
        if (calls === 2) releaseFirst = resolve;
      });
    });
    const c = make(snapshot);
    await c.start();
    await advance(INTERVAL * 10);
    expect(calls).toBe(3);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    releaseFirst();
    await advance(0);
    await advance(INTERVAL);
    expect(calls).toBe(4);
    await advance(INTERVAL * 10);
    expect(calls).toBe(4);
    c.stop();
  });

  it("does not recreate polling when initial snapshot rejects after stop", async () => {
    let rejectInitial: (error: Error) => void = () => {};
    const snapshot = vi.fn(() => new Promise<void>((_resolve, reject) => { rejectInitial = reject; }));
    const statuses: string[] = [];
    const c = make(snapshot, (status) => statuses.push(status));
    const start = c.start();
    c.stop();
    rejectInitial(new Error("late failure"));
    await start;
    await advance(INTERVAL * 3);
    expect(c.getStatus()).toBe("idle");
    expect(c.isPollingFallbackActive()).toBe(false);
    expect(statuses).toEqual(["snapshot_loading", "idle"]);
    expect(snapshot).toHaveBeenCalledTimes(1);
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
