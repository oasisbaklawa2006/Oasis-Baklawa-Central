import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import OperationsController from "../OperationsController";

/**
 * Production handheld controller polling. Pins the query contract and the actions' inputs, and the repaired defects:
 *  - a failed poll must not wipe the queue the operator is working from;
 *  - a response for a previous department (or an older poll) must never overwrite the current department's queue.
 */

type Result = { data: unknown; error: { message: string } | null };

const h = vi.hoisted(() => ({
  handler: ((_department: string) => Promise.resolve({ data: [], error: null })) as (department: string) => Promise<unknown>,
  queries: [] as Array<{ department: string; statuses: unknown; order: unknown[] }>,
  signals: [] as AbortSignal[],
  latestRefresh: null as null | (() => void),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const q: { department: string; statuses: unknown; order: unknown[] } = { department: "", statuses: null, order: [] };
      h.queries.push(q);
      const c: Record<string, unknown> = {};
      c.select = () => c;
      c.eq = (column: string, value: string) => {
        if (column === "canonical_department") q.department = value;
        return c;
      };
      c.in = (_column: string, values: unknown) => {
        q.statuses = values;
        return c;
      };
      c.order = (...args: unknown[]) => {
        q.order = args;
        return c;
      };
      c.abortSignal = (signal: AbortSignal) => {
        h.signals.push(signal);
        return c;
      };
      c.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => h.handler(q.department).then(resolve, reject);
      return c;
    },
  },
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "user-1" }, role: null }) }));
vi.mock("@/components/TopNavBar", () => ({ default: () => null }));
vi.mock("@/components/phh/JobIntakeTab", () => ({
  default: ({ jobs, onRefresh }: { jobs: Array<{ id: string }>; onRefresh: () => void }) => {
    h.latestRefresh = onRefresh; // lets a test keep a callback captured for an earlier department
    return (
    <div data-testid="intake" data-ids={jobs.map((j) => j.id).join(",")}>
      <button type="button" onClick={() => onRefresh()}>refresh-from-tab</button>
    </div>
    );
  },
}));
vi.mock("@/components/phh/JobExecutionTab", () => ({ default: () => null }));
vi.mock("@/components/phh/QuickEntryTab", () => ({ default: () => null }));
vi.mock("@/components/phh/DayEndSignoffTab", () => ({ default: () => null }));

const job = (id: string, priority = "normal") => ({ id, status: "pending", priority });
const jobs = (...ids: string[]): Promise<Result> => Promise.resolve({ data: ids.map((id) => job(id)), error: null });
const failure = (): Promise<Result> => Promise.resolve({ data: null, error: { message: "network down" } });
const POLL_MS = 15_000;
const settle = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const ids = () => screen.getByTestId("intake").getAttribute("data-ids");
const chooseDepartment = async (value: string) => {
  fireEvent.change(screen.getByRole("combobox"), { target: { value } });
  await settle(0);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
  h.latestRefresh = null;
  h.handler = () => jobs("a1", "a2");
  h.queries = [];
  h.signals = [];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("OperationsController query contract (preserved)", () => {
  it("queries production_jobs by canonical_department, the five open statuses, oldest first", async () => {
    render(<OperationsController />);
    await settle(0);
    expect(h.queries[0].department).toBe("ARABIC_SWEETS");
    expect(h.queries[0].statuses).toEqual(["pending", "accepted", "in_production", "paused", "completed"]);
    expect(h.queries[0].order).toEqual(["created_at", { ascending: true }]);
    expect(ids()).toBe("a1,a2");
  });

  it("shows the urgent banner from urgent/red jobs and polls every 15 s", async () => {
    h.handler = () => Promise.resolve({ data: [job("u1", "urgent"), job("n1"), job("r1", "red")], error: null });
    render(<OperationsController />);
    await settle(0);
    expect(screen.getByText(/2 URGENT\/RED jobs awaiting action/)).toBeTruthy();
    await settle(POLL_MS);
    expect(h.queries.length).toBe(2);
  });
});

describe("failed polls", () => {
  it("a failed poll keeps the last good queue, says so, and recovers on the next success", async () => {
    render(<OperationsController />);
    await settle(0);
    expect(ids()).toBe("a1,a2");

    h.handler = () => failure();
    await settle(POLL_MS);
    expect(ids()).toBe("a1,a2"); // not wiped
    expect(screen.getByText("Production queue unavailable")).toBeTruthy();
    expect(screen.getByText(/showing the last update/i)).toBeTruthy();

    h.handler = () => jobs("a1", "a2", "a3");
    await settle(POLL_MS);
    expect(ids()).toBe("a1,a2,a3");
    expect(screen.queryByText("Production queue unavailable")).toBeNull();
  });

  it("a failed FIRST load shows the error and an empty queue (nothing to preserve), and the Retry button reloads", async () => {
    h.handler = () => failure();
    render(<OperationsController />);
    await settle(0);
    expect(screen.getByText("Production queue unavailable")).toBeTruthy();
    expect(screen.queryByText(/showing the last update/i)).toBeNull();
    expect(ids()).toBe("");

    h.handler = () => jobs("a1");
    fireEvent.click(screen.getByText("Retry"));
    await settle(0);
    expect(ids()).toBe("a1");
  });

  it("a stale queue is never carried over to another department after a failed poll", async () => {
    h.handler = (department) => (department === "ARABIC_SWEETS" ? jobs("a1") : failure());
    render(<OperationsController />);
    await settle(0);
    expect(ids()).toBe("a1");
    await chooseDepartment("BAKERY");
    expect(ids()).toBe(""); // Arabic Sweets jobs must not appear under Bakery
    expect(screen.getByText("Production queue unavailable")).toBeTruthy();
  });
});

describe("department switching and ordering", () => {
  it("a slow response for the previous department cannot overwrite the current department's queue", async () => {
    let releaseOld: (r: Result) => void = () => {};
    let calls = 0;
    h.handler = (department) => {
      calls += 1;
      if (department === "ARABIC_SWEETS" && calls > 1) return new Promise<Result>((resolve) => { releaseOld = resolve; });
      return department === "ARABIC_SWEETS" ? jobs("a1") : jobs("b1", "b2");
    };
    render(<OperationsController />);
    await settle(0);
    await settle(POLL_MS); // slow Arabic Sweets poll starts and hangs
    await chooseDepartment("BAKERY");
    expect(ids()).toBe("b1,b2");

    releaseOld({ data: [job("a-late")], error: null });
    await settle(0);
    expect(ids()).toBe("b1,b2");
    expect(screen.getByTestId("intake").getAttribute("data-ids")).not.toContain("a-late");
  });

  it("an older poll that finishes after a newer one is ignored", async () => {
    let releaseOld: (r: Result) => void = () => {};
    let n = 0;
    h.handler = () => {
      n += 1;
      if (n === 2) return new Promise<Result>((resolve) => { releaseOld = resolve; }); // poll 2 is slow
      return jobs(n === 1 ? "v1" : "v3");
    };
    render(<OperationsController />);
    await settle(0);
    await settle(POLL_MS); // poll 2 (slow)
    await settle(POLL_MS); // poll 3 (fast, newer)
    expect(ids()).toBe("v3");
    releaseOld({ data: [job("v2-stale")], error: null });
    await settle(0);
    expect(ids()).toBe("v3");
  });

  it("the manual refresh used by job actions still reloads the queue", async () => {
    render(<OperationsController />);
    await settle(0);
    h.handler = () => jobs("a1", "a2", "a9");
    fireEvent.click(screen.getByText("refresh-from-tab"));
    await settle(0);
    expect(ids()).toBe("a1,a2,a9");
  });
});

describe("lifecycle", () => {
  it("stops polling after unmount and ignores a late response", async () => {
    let release: (r: Result) => void = () => {};
    h.handler = () => new Promise<Result>((resolve) => { release = resolve; });
    const { unmount } = render(<OperationsController />);
    await settle(0);
    unmount();
    release({ data: [job("late")], error: null });
    const calls = h.queries.length;
    await settle(POLL_MS * 3);
    expect(h.queries.length).toBe(calls);
  });

  it("a poll that never settles is abandoned at the deadline: the queue stays, the banner says so, a late answer is discarded, polling continues", async () => {
    render(<OperationsController />);
    await settle(0);
    expect(ids()).toBe("a1,a2");

    let releaseLate: (r: Result) => void = () => {};
    h.handler = () => new Promise<Result>((resolve) => { releaseLate = resolve; });
    await settle(POLL_MS); // hung poll starts
    await settle(10_000); // deadline
    expect(ids()).toBe("a1,a2");
    expect(screen.getByText("Production queue unavailable")).toBeTruthy();
    expect(screen.getByText("Production queue refresh timed out")).toBeTruthy();
    expect(screen.getByText(/showing the last update/i)).toBeTruthy();

    releaseLate({ data: [job("late")], error: null });
    await settle(0);
    expect(ids()).toBe("a1,a2");

    h.handler = () => jobs("a1", "a2", "a4");
    await settle(POLL_MS);
    expect(ids()).toBe("a1,a2,a4");
    expect(screen.queryByText("Production queue unavailable")).toBeNull();
  });

  describe("transport cancellation", () => {
    it("every queue read carries an abort signal", async () => {
      render(<OperationsController />);
      await settle(0);
      expect(h.signals).toHaveLength(1);
      expect(h.signals[0].aborted).toBe(false);
    });

    it("a hung poll is aborted at the deadline and the queue stays", async () => {
      render(<OperationsController />);
      await settle(0);
      h.handler = () => new Promise<Result>(() => {});
      await settle(POLL_MS);
      const hung = h.signals[h.signals.length - 1];
      expect(hung.aborted).toBe(false);
      await settle(10_000);
      expect(hung.aborted).toBe(true);
      expect(ids()).toBe("a1,a2");
    });

    it("repeated hangs never leave more than one active transport request", async () => {
      h.handler = () => new Promise<Result>(() => {});
      render(<OperationsController />);
      for (let i = 0; i < 4; i += 1) await settle(POLL_MS);
      const active = h.signals.filter((signal) => !signal.aborted).length;
      expect(active).toBeLessThanOrEqual(1);
      expect(h.signals.length).toBeGreaterThanOrEqual(4);
    });

    it("switching department aborts the previous department's request", async () => {
      let release: (r: Result) => void = () => {};
      let n = 0;
      h.handler = (department) => {
        n += 1;
        if (department === "ARABIC_SWEETS" && n > 1) return new Promise<Result>((resolve) => { release = resolve; });
        return department === "ARABIC_SWEETS" ? jobs("a1") : jobs("b1");
      };
      render(<OperationsController />);
      await settle(0);
      await settle(POLL_MS); // slow Arabic Sweets poll in flight
      const slow = h.signals[h.signals.length - 1];
      await chooseDepartment("BAKERY");
      expect(slow.aborted).toBe(true);
      expect(ids()).toBe("b1");
      release({ data: null, error: { message: "AbortError" } }); // the aborted request resolves with an error
      await settle(0);
      expect(ids()).toBe("b1");
      expect(screen.queryByText("Production queue unavailable")).toBeNull();
    });

    it("a refresh callback captured for the PREVIOUS department cannot abort the new department's load", async () => {
      let releaseB: (r: Result) => void = () => {};
      h.handler = (department) => (department === "BAKERY" ? new Promise<Result>((resolve) => { releaseB = resolve; }) : jobs("a1"));
      render(<OperationsController />);
      await settle(0);
      const staleRefresh = h.latestRefresh; // handed to the tab while Arabic Sweets was selected
      expect(staleRefresh).not.toBeNull();

      await chooseDepartment("BAKERY"); // Bakery's read is now in flight
      const bakeryRead = h.signals[h.signals.length - 1];
      const readsBefore = h.queries.length;
      expect(bakeryRead.aborted).toBe(false);

      await act(async () => {
        staleRefresh?.(); // e.g. an accept that finished after the operator switched department
      });
      await settle(0);
      expect(bakeryRead.aborted).toBe(false); // the stale callback did not abort Bakery's read
      expect(h.queries.length).toBe(readsBefore); // and started no read of its own

      releaseB({ data: [job("b1")], error: null });
      await settle(0);
      expect(ids()).toBe("b1"); // Bakery shows as soon as its own read answers, not after the next 15 s poll
    });

    it("a manual refresh aborts the running poll and an AbortError from it is not shown as a failure", async () => {
      let releaseOld: (r: Result) => void = () => {};
      let n = 0;
      h.handler = () => {
        n += 1;
        return n === 2 ? new Promise<Result>((resolve) => { releaseOld = resolve; }) : jobs("a1", "a2");
      };
      render(<OperationsController />);
      await settle(0);
      await settle(POLL_MS); // poll #2 hangs
      const old = h.signals[h.signals.length - 1];
      fireEvent.click(screen.getByText("refresh-from-tab")); // manual refresh (job action)
      await settle(0);
      expect(old.aborted).toBe(true);
      releaseOld({ data: null, error: { message: "AbortError" } });
      await settle(0);
      expect(screen.queryByText("Production queue unavailable")).toBeNull();
      expect(ids()).toBe("a1,a2");
    });

    it("unmount aborts the active request", async () => {
      h.handler = () => new Promise<Result>(() => {});
      const { unmount } = render(<OperationsController />);
      await settle(0);
      const signal = h.signals[0];
      unmount();
      expect(signal.aborted).toBe(true);
    });
  });
});

describe("phone and desktop used together", () => {
  it("reads the queue again as soon as this device is picked up", async () => {
    render(<OperationsController />);
    await settle(0);
    h.handler = () => jobs("a3");
    fireEvent(window, new Event("focus"));
    await settle(0);
    expect(ids()).toBe("a3");
  });
});
