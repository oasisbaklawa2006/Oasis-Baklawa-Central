import { StrictMode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EMPTY_THREE_PGS_SNAPSHOT } from "../threePgsCommandCentreModel";

/**
 * 3PGS TV wall: one read at a time, a hung read is abandoned (transport aborted) with a visible state, the last good
 * snapshot is kept and dated, a failed FIRST read is "unavailable" (never zeros), and a late answer can never overwrite
 * fresher state.
 */

type Snapshot = typeof EMPTY_THREE_PGS_SNAPSHOT;
type Result = { snapshot: Snapshot | null; error: string | null };

const h = vi.hoisted(() => ({
  load: (() => Promise.resolve({ snapshot: null, error: null })) as () => Promise<unknown>,
  calls: 0,
  signals: [] as AbortSignal[],
}));

vi.mock("@/lib/threePgsSnapshotLoader", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/threePgsSnapshotLoader")>();
  return {
    ...original,
    loadThreePgsCommandCentreSnapshotSafe: (signal?: AbortSignal) => {
      h.calls += 1;
      if (signal) h.signals.push(signal);
      return h.load();
    },
  };
});

import ThreePgsTV from "../ThreePgsTV";

const REFRESH_MS = 30_000;
const DEADLINE_MS = 20_000;
const withDemand: Snapshot = {
  ...EMPTY_THREE_PGS_SNAPSHOT,
  demand: [{ demand_id: "d1", demand_reference: "PNA-1", demand_source_type: "pna", priority_rank: 1, sku: "BOX-1", location_code: "3PGS", outstanding_qty: 4 }],
};
const ok = (snapshot: Snapshot = withDemand): Promise<Result> => Promise.resolve({ snapshot, error: null });
const settle = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const lastSuccess = () => screen.queryByTestId("three-pgs-last-success")?.textContent ?? null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
  h.calls = 0;
  h.signals = [];
  h.load = () => ok();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ThreePgsTV initial state", () => {
  it("shows data, Live and the last successful update after a successful read; reads again every interval", async () => {
    render(<ThreePgsTV />);
    await settle(0);
    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.getByText("BOX-1")).toBeTruthy();
    expect(lastSuccess()).toMatch(/Last successful update/);
    await settle(REFRESH_MS);
    expect(h.calls).toBe(2);
  });

  it("a genuine successful EMPTY snapshot is shown as live empty (distinct from unavailable)", async () => {
    h.load = () => ok(EMPTY_THREE_PGS_SNAPSHOT);
    render(<ThreePgsTV />);
    await settle(0);
    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.getByText("No orders need third-party goods right now.")).toBeTruthy();
    expect(screen.queryByTestId("three-pgs-unavailable")).toBeNull();
    expect(lastSuccess()).not.toBeNull();
  });

  it("a failed FIRST read is unavailable: no quantities, no 'no demand' claim, no last-success time", async () => {
    h.load = () => Promise.resolve({ snapshot: null, error: "boom" });
    render(<ThreePgsTV />);
    await settle(0);
    expect(screen.getByTestId("three-pgs-unavailable")).toBeTruthy();
    expect(screen.getByText("Unavailable")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("boom");
    expect(screen.queryByText("No orders need third-party goods right now.")).toBeNull();
    expect(screen.queryByText("Top priority demand")).toBeNull();
    expect(lastSuccess()).toBeNull();
  });

  it("a FIRST read that times out is unavailable, aborts its transport, and recovers on the next tick", async () => {
    h.load = () => new Promise<Result>(() => {});
    render(<ThreePgsTV />);
    await settle(DEADLINE_MS);
    expect(h.signals[0]?.aborted).toBe(true);
    expect(screen.getByTestId("three-pgs-unavailable")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(/timed out/i);
    expect(screen.queryByText("No orders need third-party goods right now.")).toBeNull();

    h.load = () => ok();
    await settle(REFRESH_MS - DEADLINE_MS);
    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.getByText("BOX-1")).toBeTruthy();
  });
});

describe("ThreePgsTV bounded snapshots", () => {
  it("keeps empty demand accurate for a procurement-only cap, preserves stale warning and clears it on recovery", async () => {
    const capped: Snapshot = {
      ...EMPTY_THREE_PGS_SNAPSHOT,
      procurement: Array.from({ length: 100 }, (_, index) => ({
        id: "p" + index, requirement_number: "P-" + index, sku: "BOX-1",
        destination_store_code: "3PGS", shortage_qty: 0, fulfilled_qty: 1,
        vendor_reference: null, expected_at: null, status: "closed",
      })),
    };
    h.load = () => ok(capped);
    render(<ThreePgsTV />);
    await settle(0);
    expect(screen.getByText("Live / bounded")).toBeTruthy();
    expect(screen.getByTestId("three-pgs-read-limit").textContent).toContain("procurement (100)");
    expect(screen.getByText("No orders need third-party goods right now.")).toBeTruthy();
    expect(screen.queryByText("No demand in the returned subset; additional items may exist.")).toBeNull();
    const stamp = lastSuccess();

    h.load = () => Promise.resolve({ snapshot: null, error: "bounded refresh failed" });
    await settle(REFRESH_MS);
    expect(screen.getByText("Stale / error")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("bounded refresh failed");
    expect(screen.getByTestId("three-pgs-read-limit")).toBeTruthy();
    expect(lastSuccess()).toBe(stamp);

    h.load = () => ok(EMPTY_THREE_PGS_SNAPSHOT);
    await settle(REFRESH_MS);
    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.queryByTestId("three-pgs-read-limit")).toBeNull();
    expect(screen.getByText("No orders need third-party goods right now.")).toBeTruthy();
    expect(screen.queryByText("Stale / error")).toBeNull();
    expect(lastSuccess()).not.toBe(stamp);
  });
});

describe("ThreePgsTV after data exists", () => {
  it("a later failure keeps the last snapshot, marks it stale, and the last-success time does not move with the wall clock", async () => {
    render(<ThreePgsTV />);
    await settle(0);
    const stamp = lastSuccess();
    const clockBefore = screen.getByText(/^\d{2}:\d{2}/).textContent;

    h.load = () => Promise.resolve({ snapshot: null, error: "boom" });
    await settle(REFRESH_MS * 2);
    expect(screen.getByText("Stale / error")).toBeTruthy();
    expect(screen.getByText("BOX-1")).toBeTruthy(); // retained
    expect(lastSuccess()).toBe(stamp); // unchanged by failures
    expect(screen.getByText(/^\d{2}:\d{2}/).textContent).not.toBe(clockBefore); // the wall clock moved on
  });

  it("recovers to Live and refreshes the last-success time", async () => {
    render(<ThreePgsTV />);
    await settle(0);
    const first = lastSuccess();
    h.load = () => Promise.resolve({ snapshot: null, error: "boom" });
    await settle(REFRESH_MS);
    h.load = () => ok();
    await settle(REFRESH_MS);
    expect(screen.getByText("Live")).toBeTruthy();
    expect(lastSuccess()).not.toBe(first);
  });

  it("a hung read after data is abandoned (transport aborted), data stays, and a late answer cannot overwrite the stale state", async () => {
    render(<ThreePgsTV />);
    await settle(0);
    let release: (r: Result) => void = () => {};
    h.load = () => new Promise<Result>((resolve) => { release = resolve; });
    await settle(REFRESH_MS); // tick starts the hung read
    await settle(DEADLINE_MS);
    expect(h.signals[1]?.aborted).toBe(true);
    expect(screen.getByText("Stale / error")).toBeTruthy();
    expect(screen.getByText("BOX-1")).toBeTruthy();

    release({ snapshot: EMPTY_THREE_PGS_SNAPSHOT, error: null }); // arrives before the next tick
    await settle(0);
    expect(screen.getByText("Stale / error")).toBeTruthy();
    expect(screen.getByText("BOX-1")).toBeTruthy();
  });
});

describe("ThreePgsTV lifecycle", () => {
  it("never stacks reads: a slow read inside the deadline is not joined by another", async () => {
    let release: (r: Result) => void = () => {};
    h.load = () => new Promise<Result>((resolve) => { release = resolve; });
    render(<ThreePgsTV />);
    await settle(DEADLINE_MS - 1_000);
    expect(h.calls).toBe(1);
    release({ snapshot: withDemand, error: null });
    await settle(0);
    expect(screen.getByText("Live")).toBeTruthy();
  });

  it("repeated hangs: every abandoned read is aborted and at most one transport is ever pending", async () => {
    h.load = () => new Promise<Result>(() => {});
    render(<ThreePgsTV />);
    for (let i = 0; i < 3; i += 1) await settle(REFRESH_MS);
    expect(h.calls).toBe(4);
    const pending = h.signals.filter((signal) => !signal.aborted).length;
    expect(pending).toBeLessThanOrEqual(1);
    expect(h.signals.slice(0, -1).every((signal) => signal.aborted)).toBe(true);
  });

  it("unmount aborts the in-flight read, stops polling and ignores a late answer", async () => {
    let release: (r: Result) => void = () => {};
    h.load = () => new Promise<Result>((resolve) => { release = resolve; });
    const { unmount } = render(<ThreePgsTV />);
    await settle(0);
    unmount();
    expect(h.signals[0]?.aborted).toBe(true);
    release({ snapshot: withDemand, error: null });
    const calls = h.calls;
    await settle(REFRESH_MS * 3);
    expect(h.calls).toBe(calls);
  });

  it("is safe under StrictMode: the cancelled mount is aborted and exactly one interval survives", async () => {
    render(
      <StrictMode>
        <ThreePgsTV />
      </StrictMode>,
    );
    await settle(0);
    expect(screen.getByText("BOX-1")).toBeTruthy();
    const before = h.calls;
    await settle(REFRESH_MS);
    expect(h.calls - before).toBe(1);
  });
});
