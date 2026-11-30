import { StrictMode, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Polling reliability of the department execution board hook: the four reads are published together (never new queue
 * items beside older scans/events), only the newest refresh may publish, an explicit refresh (after a write) is never
 * skipped, the poll never starts a second read, and nothing publishes after unmount.
 */

type Row = Record<string, unknown>;
type TableRead = () => Promise<{ data: unknown; error: { message: string } | null }>;

const h = vi.hoisted(() => ({
  list: (() => Promise.resolve([])) as () => Promise<unknown[]>,
  tables: {
    operational_scan_records: (() => Promise.resolve({ data: [], error: null })) as TableRead,
    operational_events: (() => Promise.resolve({ data: [], error: null })) as TableRead,
    inventory_reservations: (() => Promise.resolve({ data: [], error: null })) as TableRead,
  },
  listCalls: 0,
}));

vi.mock("@/lib/operational-execution", () => ({
  createSupabaseOperationalExecutionBundle: () => ({
    read: { listDepartmentQueueItems: () => { h.listCalls += 1; return h.list(); } },
    execution: {},
  }),
  OperationalExecutionError: class extends Error {},
}));
vi.mock("@/lib/barcode-execution", () => ({ createSupabaseBarcodeExecutionBundle: () => ({ execution: {} }) }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, role: "admin" }) }));
vi.mock("@/lib/execution-boards", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/execution-boards")>();
  return { ...original, projectExecutionBoardLanes: () => ({}) };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const c: Record<string, unknown> = {};
      c.select = () => c;
      c.order = () => c;
      // Fixed table keys (no dynamic property access on a runtime string).
      c.limit = () => {
        if (table === "operational_scan_records") return h.tables.operational_scan_records();
        if (table === "operational_events") return h.tables.operational_events();
        return h.tables.inventory_reservations();
      };
      return c;
    },
  },
}));

import { useDepartmentExecutionBoard } from "../useDepartmentExecutionBoard";

const POLL_MS = 45_000;
const item = (id: string) => ({ id, version: 1, entityId: "e-" + id });
const scan = (id: string): Row => ({ id, created_at: "2026-11-29T10:00:00Z" });
const event = (id: string): Row => ({ id, event_type: "queue_created", title: "t", created_at: "2026-11-29T10:00:00Z" });
const ok = (data: Row[]) => () => Promise.resolve({ data, error: null });
const fail = (message: string) => () => Promise.resolve({ data: null, error: { message } });
const settle = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const render = (strict = false) =>
  renderHook(() => useDepartmentExecutionBoard("production"), strict ? { wrapper: ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode> } : undefined);
const ids = (rows: Array<{ id: string }>) => rows.map((r) => r.id).join(",");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
  h.listCalls = 0;
  h.list = () => Promise.resolve([item("i1")]);
  h.tables.operational_scan_records = ok([scan("s1")]);
  h.tables.operational_events = ok([event("ev1")]);
  h.tables.inventory_reservations = ok([]);
});
afterEach(() => vi.useRealTimers());

describe("useDepartmentExecutionBoard polling", () => {
  it("publishes queue items, scans and events from one successful refresh and polls on its interval", async () => {
    const { result } = render();
    await settle(0);
    expect(ids(result.current.items)).toBe("i1");
    expect(ids(result.current.scans as Array<{ id: string }>)).toBe("s1");
    expect(ids(result.current.events)).toBe("ev1");
    expect(result.current.error).toBeNull();
    expect(result.current.lastLoadedAt).not.toBeNull();
    await settle(POLL_MS);
    expect(h.listCalls).toBe(2);
  });

  it("tolerates a missing optional table exactly as before", async () => {
    h.tables.operational_scan_records = fail('relation "operational_scan_records" does not exist');
    const { result } = render();
    await settle(0);
    expect(result.current.error).toBeNull();
    expect(ids(result.current.items)).toBe("i1");
  });

  it("a failure part-way through leaves the previous consistent snapshot: new items are NOT shown beside old scans/events", async () => {
    const { result } = render();
    await settle(0);
    const loadedAt = result.current.lastLoadedAt;

    h.list = () => Promise.resolve([item("i2")]); // the first read succeeds with newer data ...
    h.tables.operational_events = fail("events unavailable"); // ... the third read fails
    await settle(POLL_MS);

    expect(result.current.error).toBe("events unavailable");
    expect(ids(result.current.items)).toBe("i1"); // not i2
    expect(ids(result.current.events)).toBe("ev1");
    expect(result.current.lastLoadedAt).toBe(loadedAt);

    h.tables.operational_events = ok([event("ev2")]);
    await settle(POLL_MS);
    expect(result.current.error).toBeNull();
    expect(ids(result.current.items)).toBe("i2");
    expect(ids(result.current.events)).toBe("ev2");
  });

  it("the poll never starts a second read while one is still within its deadline", async () => {
    const { result } = render();
    await settle(0); // the initial refresh completes, so only the poll guard can stop the 45 s tick below
    expect(h.listCalls).toBe(1);

    await settle(POLL_MS - 1_000); // 44 s
    let releaseExplicit: (rows: unknown[]) => void = () => {};
    h.list = () => new Promise<unknown[]>((resolve) => { releaseExplicit = resolve; });
    let explicit: Promise<void> = Promise.resolve();
    await act(async () => {
      explicit = result.current.refresh(); // an explicit refresh is now in flight (deferred read)
    });
    expect(h.listCalls).toBe(2);

    await settle(1_000); // the 45 s poll tick fires while that refresh is still active
    expect(h.listCalls).toBe(2); // the guard skipped the tick: no second concurrent read

    releaseExplicit([item("explicit")]);
    await act(async () => {
      await explicit;
    });
    expect(ids(result.current.items)).toBe("explicit");
  });

  it("an explicit refresh (after a write) is not skipped while a poll is running, and the older result cannot overwrite it", async () => {
    let releaseSlow: (rows: unknown[]) => void = () => {};
    let n = 0;
    h.list = () => {
      n += 1;
      return n === 1 ? new Promise<unknown[]>((resolve) => { releaseSlow = resolve; }) : Promise.resolve([item("fresh")]);
    };
    const { result } = render();
    await settle(0); // first (slow) read in flight
    await act(async () => {
      await result.current.refresh(); // the operator's own action
    });
    expect(ids(result.current.items)).toBe("fresh");

    releaseSlow([item("stale")]);
    await settle(0);
    expect(ids(result.current.items)).toBe("fresh");
  });

  it("ignores a response that arrives after unmount and stops polling", async () => {
    let release: (rows: unknown[]) => void = () => {};
    h.list = () => new Promise<unknown[]>((resolve) => { release = resolve; });
    const { unmount } = render();
    await settle(0);
    unmount();
    release([item("late")]);
    await settle(POLL_MS * 3);
    expect(h.listCalls).toBe(1);
  });

  it("is safe under StrictMode: the cancelled first read cannot publish and one interval survives", async () => {
    const { result } = render(true);
    await settle(0);
    expect(ids(result.current.items)).toBe("i1");
    const before = h.listCalls;
    await settle(POLL_MS);
    expect(h.listCalls - before).toBe(1);
  });

  it("a read that never settles is abandoned at the deadline: previous data stays, the error says so, polling resumes, a late answer is discarded", async () => {
    const { result } = render();
    await settle(0);
    expect(ids(result.current.items)).toBe("i1");

    let releaseLate: (rows: unknown[]) => void = () => {};
    h.list = () => new Promise<unknown[]>((resolve) => { releaseLate = resolve; });
    await settle(POLL_MS); // poll starts the hung read
    await settle(20_000); // deadline
    expect(result.current.error).toMatch(/timed out/i);
    expect(ids(result.current.items)).toBe("i1");

    releaseLate([item("late")]);
    await settle(0);
    expect(ids(result.current.items)).toBe("i1"); // not published

    h.list = () => Promise.resolve([item("i3")]);
    await settle(POLL_MS); // the poll slot was freed, so the next tick reads again
    expect(ids(result.current.items)).toBe("i3");
    expect(result.current.error).toBeNull();
  });

  it("repeated hangs never accumulate: each is abandoned and the next tick starts exactly one new read", async () => {
    h.list = () => new Promise<unknown[]>(() => {});
    render();
    await settle(0);
    for (let i = 0; i < 3; i += 1) await settle(POLL_MS);
    expect(h.listCalls).toBe(4);
  });

  describe("committed write followed by a refresh (runWrite)", () => {
    const loaded = async () => {
      const hook = render();
      await settle(0);
      expect(hook.result.current.canWrite).toBe(true);
      return hook;
    };
    const write = vi.fn(async () => ({ item: { version: 2 }, committed: true }));

    beforeEach(() => write.mockClear());

    it("a never-settling post-write refresh returns within its deadline with the TRUE result, no duplicate write, and the error names the refresh", async () => {
      const hook = await loaded();
      h.list = () => new Promise<unknown[]>(() => {}); // the refresh after the write hangs
      let returned: unknown = "pending";
      await act(async () => {
        void hook.result.current.runWrite(write as never).then((r) => { returned = r; });
        await vi.advanceTimersByTimeAsync(19_000);
      });
      expect(returned).toBe("pending"); // still inside the deadline
      await settle(1_100);
      expect(returned).toMatchObject({ committed: true }); // truthful acknowledgement of the committed write
      expect(write).toHaveBeenCalledTimes(1);
      expect(hook.result.current.error).toMatch(/Board refresh timed out/);
      expect(hook.result.current.error).not.toMatch(/Action failed/);
    });

    it("a post-write refresh that FAILS still returns the committed result (the write is not reported as failed)", async () => {
      const hook = await loaded();
      h.tables.operational_events = fail("events unavailable");
      let out: unknown;
      await act(async () => {
        out = await hook.result.current.runWrite(write as never);
      });
      expect(out).toMatchObject({ committed: true });
      expect(write).toHaveBeenCalledTimes(1);
      expect(hook.result.current.error).toBe("events unavailable");
    });

    it("automatic polling recovers after a hung post-write refresh", async () => {
      const hook = await loaded();
      h.list = () => new Promise<unknown[]>(() => {});
      await act(async () => {
        void hook.result.current.runWrite(write as never);
        await vi.advanceTimersByTimeAsync(20_100);
      });
      h.list = () => Promise.resolve([item("after")]);
      await settle(POLL_MS);
      expect(ids(hook.result.current.items)).toBe("after");
      expect(hook.result.current.error).toBeNull();
    });
  });

  describe("sequential reads stop for dead refreshes", () => {
    it("an expired refresh starts no later read even if its first read finally returns", async () => {
      let releaseFirst: (rows: unknown[]) => void = () => {};
      h.list = () => new Promise<unknown[]>((resolve) => { releaseFirst = resolve; });
      let scanReads = 0;
      h.tables.operational_scan_records = () => { scanReads += 1; return Promise.resolve({ data: [], error: null }); };
      render();
      await settle(20_100); // deadline
      releaseFirst([item("late")]);
      await settle(0);
      expect(scanReads).toBe(0); // the sequential scan read never started
    });

    it("a superseded refresh starts no later read", async () => {
      let releaseFirst: (rows: unknown[]) => void = () => {};
      let n = 0;
      h.list = () => (++n === 1 ? new Promise<unknown[]>((resolve) => { releaseFirst = resolve; }) : Promise.resolve([item("fresh")]));
      let scanReads = 0;
      h.tables.operational_scan_records = () => { scanReads += 1; return Promise.resolve({ data: [], error: null }); };
      const { result } = render();
      await settle(0);
      await act(async () => { await result.current.refresh(); }); // supersedes the first
      const readsAfterSecond = scanReads;
      releaseFirst([item("stale")]);
      await settle(0);
      expect(scanReads).toBe(readsAfterSecond);
      expect(ids(result.current.items)).toBe("fresh");
    });

    it("switching boards: a late answer for the previous board cannot publish", async () => {
      let releaseOld: (rows: unknown[]) => void = () => {};
      let n = 0;
      h.list = () => (++n === 1 ? new Promise<unknown[]>((resolve) => { releaseOld = resolve; }) : Promise.resolve([item("assembly")]));
      const hook = renderHook(({ board }) => useDepartmentExecutionBoard(board), { initialProps: { board: "production" as const } });
      await settle(0);
      hook.rerender({ board: "assembly" as never });
      await settle(0);
      expect(ids(hook.result.current.items)).toBe("assembly");
      releaseOld([item("production-late")]);
      await settle(0);
      expect(ids(hook.result.current.items)).toBe("assembly");
    });
  });
});
