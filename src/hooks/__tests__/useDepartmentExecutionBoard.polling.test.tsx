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
    h.list = () => new Promise<unknown[]>(() => {});
    render();
    await settle(19_000);
    expect(h.listCalls).toBe(1);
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
});
