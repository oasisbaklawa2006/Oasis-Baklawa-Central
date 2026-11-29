import { StrictMode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EMPTY_THREE_PGS_SNAPSHOT } from "../threePgsCommandCentreModel";

/**
 * Polling reliability of the 3PGS TV wall: one read at a time, a hung read is abandoned with a visible
 * "Stale / error" state, the last good snapshot is kept, and a late answer can never overwrite fresher state.
 */

type Result = { snapshot: typeof EMPTY_THREE_PGS_SNAPSHOT | null; error: string | null };

const h = vi.hoisted(() => ({
  load: (() => Promise.resolve({ snapshot: null, error: null })) as () => Promise<unknown>,
  calls: 0,
}));

vi.mock("@/lib/threePgsSnapshotLoader", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/threePgsSnapshotLoader")>();
  return {
    ...original,
    loadThreePgsCommandCentreSnapshotSafe: () => {
      h.calls += 1;
      return h.load();
    },
  };
});

import ThreePgsTV from "../ThreePgsTV";

const REFRESH_MS = 30_000;
const DEADLINE_MS = 20_000;
const good = (): Promise<Result> => Promise.resolve({ snapshot: EMPTY_THREE_PGS_SNAPSHOT, error: null });
const settle = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
  h.calls = 0;
  h.load = good;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ThreePgsTV polling", () => {
  it("shows Live after a successful read and reads again every refresh interval", async () => {
    render(<ThreePgsTV />);
    await settle(0);
    expect(screen.getByText("Live")).toBeTruthy();
    expect(h.calls).toBe(1);
    await settle(REFRESH_MS);
    expect(h.calls).toBe(2);
  });

  it("a failed read keeps the screen in a visible stale/error state and recovers on the next success", async () => {
    render(<ThreePgsTV />);
    await settle(0);
    h.load = () => Promise.resolve({ snapshot: null, error: "boom" });
    await settle(REFRESH_MS);
    expect(screen.getByText("Stale / error")).toBeTruthy();
    expect(screen.getByText("boom")).toBeTruthy();
    h.load = good;
    await settle(REFRESH_MS);
    expect(screen.getByText("Live")).toBeTruthy();
  });

  it("never stacks reads: a slow read inside the deadline is not joined by another", async () => {
    let release: (r: Result) => void = () => {};
    h.load = () => new Promise<Result>((resolve) => { release = resolve; });
    render(<ThreePgsTV />);
    await settle(DEADLINE_MS - 1_000);
    expect(h.calls).toBe(1);
    release({ snapshot: EMPTY_THREE_PGS_SNAPSHOT, error: null });
    await settle(0);
    expect(screen.getByText("Live")).toBeTruthy();
  });

  it("a read that never settles is abandoned at the deadline with a visible error, and polling continues", async () => {
    h.load = () => new Promise<Result>(() => {});
    render(<ThreePgsTV />);
    await settle(DEADLINE_MS);
    expect(screen.getByText("Stale / error")).toBeTruthy();
    expect(screen.getByText(/timed out/i)).toBeTruthy();
    expect(h.calls).toBe(1);

    h.load = good;
    await settle(REFRESH_MS - DEADLINE_MS); // next interval tick
    expect(h.calls).toBe(2);
    expect(screen.getByText("Live")).toBeTruthy();
  });

  it("a late answer from an abandoned read cannot overwrite the visible stale/error state", async () => {
    let release: (r: Result) => void = () => {};
    h.load = () => new Promise<Result>((resolve) => { release = resolve; });
    render(<ThreePgsTV />);
    await settle(DEADLINE_MS);
    expect(screen.getByText("Stale / error")).toBeTruthy();

    release({ snapshot: EMPTY_THREE_PGS_SNAPSHOT, error: null }); // arrives before the next tick
    await settle(0);
    expect(screen.getByText("Stale / error")).toBeTruthy();
  });

  it("stops polling and ignores an in-flight read after unmount", async () => {
    let release: (r: Result) => void = () => {};
    h.load = () => new Promise<Result>((resolve) => { release = resolve; });
    const { unmount } = render(<ThreePgsTV />);
    await settle(0);
    unmount();
    release({ snapshot: EMPTY_THREE_PGS_SNAPSHOT, error: null });
    const calls = h.calls;
    await settle(REFRESH_MS * 3);
    expect(h.calls).toBe(calls);
  });

  it("is safe under StrictMode: exactly one interval survives", async () => {
    render(
      <StrictMode>
        <ThreePgsTV />
      </StrictMode>,
    );
    await settle(0);
    const before = h.calls;
    await settle(REFRESH_MS);
    expect(h.calls - before).toBe(1);
  });
});
