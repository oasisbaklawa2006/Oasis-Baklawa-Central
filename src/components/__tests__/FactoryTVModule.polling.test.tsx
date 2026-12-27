import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import FactoryTVModule from "../FactoryTVModule";

/**
 * Factory TV wall polling: a read that never settles must not leave the wall spinning forever or silently stale; the
 * newest read wins; a late answer is discarded; unmount stops polling. Query contract is pinned in FactoryTVModule.test.
 */

type Result = { data: unknown; error: { message: string } | null };

const h = vi.hoisted(() => ({
  jobs: (() => Promise.resolve({ data: [], error: null })) as () => Promise<unknown>,
  calls: 0,
  signals: [] as AbortSignal[],
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (relation: string) => {
      const c: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order"]) c[m] = () => c;
      c.abortSignal = (signal: AbortSignal) => {
        h.signals.push(signal);
        return c;
      };
      c.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => {
        if (relation !== "production_jobs") return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        h.calls += 1;
        return h.jobs().then(resolve, reject);
      };
      return c;
    },
  },
}));

const REFRESH_MS = 30_000;
const row = (id: string) => ({
  id, order_id: null, assigned_qty: 5, produced_qty: 0, priority: "normal", status: "pending", department: "bakery",
  created_at: "2026-11-29T08:00:00Z", product: { name: "Item " + id, sku: "S-" + id, image_url: null, uom: "PCS" },
});
const jobs = (...ids: string[]): Promise<Result> => Promise.resolve({ data: ids.map(row), error: null });
const settle = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const mount = () => render(<FactoryTVModule category="Bakery" departmentFilter="Bakery" title="Bakery Line" />);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
  h.calls = 0;
  h.signals = [];
  h.jobs = () => jobs("a");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("FactoryTVModule polling", () => {
  it("shows the jobs and re-reads every refresh interval (preserved)", async () => {
    mount();
    await settle(0);
    expect(screen.getByText("Item a", { selector: "article *" })).toBeTruthy();
    await settle(REFRESH_MS);
    expect(h.calls).toBe(2);
  });

  it("a first read that never settles ends in the visible error state, not an endless spinner", async () => {
    h.jobs = () => new Promise<Result>(() => {});
    mount();
    await settle(19_000);
    expect(screen.queryByText(/Could not load/)).toBeNull(); // still inside the deadline
    await settle(1_000);
    expect(screen.getByText("Could not load Bakery Line")).toBeTruthy();
    expect(screen.getByText("Production queue timed out")).toBeTruthy();
  });

  it("a hung poll after data is shown as an error (never silently stale), a late answer is discarded, and the next poll recovers", async () => {
    mount();
    await settle(0);
    expect(screen.getByText("Item a", { selector: "article *" })).toBeTruthy();

    let releaseLate: (r: Result) => void = () => {};
    h.jobs = () => new Promise<Result>((resolve) => { releaseLate = resolve; });
    await settle(REFRESH_MS); // hung poll starts
    await settle(20_000); // deadline
    expect(screen.getByText("Production queue timed out")).toBeTruthy();

    releaseLate({ data: [row("late")], error: null });
    await settle(0);
    expect(screen.queryByText("Item late")).toBeNull();
    expect(screen.getByText("Production queue timed out")).toBeTruthy();

    h.jobs = () => jobs("b");
    await settle(REFRESH_MS - 20_000);
    expect(screen.getByText("Item b", { selector: "article *" })).toBeTruthy();
    expect(screen.queryByText("Production queue timed out")).toBeNull();
  });

  it("an older slow read cannot overwrite a newer one", async () => {
    let releaseOld: (r: Result) => void = () => {};
    let n = 0;
    h.jobs = () => {
      n += 1;
      return n === 1 ? new Promise<Result>((resolve) => { releaseOld = resolve; }) : jobs("new");
    };
    mount();
    await settle(REFRESH_MS); // second read, fast
    expect(screen.getByText("Item new", { selector: "article *" })).toBeTruthy();
    releaseOld({ data: [row("old")], error: null });
    await settle(0);
    expect(screen.queryByText("Item old")).toBeNull();
  });

  it("stops polling after unmount", async () => {
    const { unmount } = mount();
    await settle(0);
    unmount();
    const calls = h.calls;
    await settle(REFRESH_MS * 3);
    expect(h.calls).toBe(calls);
  });

  describe("transport cancellation", () => {
    it("each read carries an abort signal", async () => {
      mount();
      await settle(0);
      expect(h.signals.length).toBeGreaterThanOrEqual(1);
      expect(h.signals[0].aborted).toBe(false);
    });

    it("a hung read is aborted at the deadline", async () => {
      h.jobs = () => new Promise<Result>(() => {});
      mount();
      await settle(19_000);
      expect(h.signals[0].aborted).toBe(false);
      await settle(1_100);
      expect(h.signals[0].aborted).toBe(true);
    });

    it("repeated hangs never leave more than one active transport request", async () => {
      h.jobs = () => new Promise<Result>(() => {});
      mount();
      for (let i = 0; i < 4; i += 1) await settle(REFRESH_MS);
      expect(h.signals.filter((signal) => !signal.aborted).length).toBeLessThanOrEqual(1);
      expect(h.calls).toBeGreaterThanOrEqual(4);
    });

    it("a newer poll aborts the older request and the older (aborted) answer is not shown", async () => {
      let releaseOld: (r: Result) => void = () => {};
      let n = 0;
      h.jobs = () => (++n === 1 ? new Promise<Result>((resolve) => { releaseOld = resolve; }) : jobs("new"));
      mount();
      await settle(0);
      const first = h.signals[0];
      await settle(REFRESH_MS);
      expect(first.aborted).toBe(true);
      releaseOld({ data: null, error: { message: "AbortError" } });
      await settle(0);
      expect(screen.getByText("Item new", { selector: "article *" })).toBeTruthy();
      expect(screen.queryByText(/Could not load/)).toBeNull();
    });

    it("a dependency change BEFORE the deadline aborts the older request, and its late answer cannot replace the new board", async () => {
      let releaseOld: (r: Result) => void = () => {};
      let n = 0;
      h.jobs = () => (++n === 1 ? new Promise<Result>((resolve) => { releaseOld = resolve; }) : jobs("new"));
      const { rerender } = mount();
      await settle(0);
      const first = h.signals[0];
      await settle(5_000); // well inside the 20 s deadline: the deadline cannot be what aborts it
      expect(first.aborted).toBe(false);

      rerender(<FactoryTVModule category="Chocolate" departmentFilter="Chocolates" title="Chocolate Line" />);
      await settle(0);
      expect(first.aborted).toBe(true);
      expect(screen.getByText("Item new", { selector: "article *" })).toBeTruthy();

      releaseOld({ data: [row("old")], error: null });
      await settle(0);
      expect(screen.queryByText("Item old")).toBeNull();
      expect(screen.getByText("Item new", { selector: "article *" })).toBeTruthy();
      expect(screen.queryByText(/Could not load/)).toBeNull();
    });

    it("unmount aborts the active request", async () => {
      h.jobs = () => new Promise<Result>(() => {});
      const { unmount } = mount();
      await settle(0);
      const signal = h.signals[0];
      unmount();
      expect(signal.aborted).toBe(true);
    });
  });
});
