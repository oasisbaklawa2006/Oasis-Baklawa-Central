import { StrictMode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import AdminDepartment from "../AdminDepartment";

/**
 * Regression tests for the Factory Floor "department queue" board.
 *
 * They pin the behaviour that must NOT change (department matching, urgent/standby split,
 * oldest-first ordering, produced-today total) and the defects that were repaired:
 *  - the one-second clock re-rendered every requisition card each second;
 *  - 15-second polls could overlap;
 *  - a failed poll was invisible, and a failed first load rendered as "No urgent requirements".
 */

type Result = { data: unknown; error: unknown };
type Handler = () => Promise<Result>;

const h = vi.hoisted(() => ({
  handlers: {
    store_requisitions: (() => Promise.resolve({ data: null, error: null })) as () => Promise<{ data: unknown; error: unknown }>,
    production_jobs: (() => Promise.resolve({ data: [], error: null })) as () => Promise<{ data: unknown; error: unknown }>,
    daily_production_logs: (() => Promise.resolve({ data: null, error: null })) as () => Promise<{ data: unknown; error: unknown }>,
  },
  calls: { store_requisitions: 0, production_jobs: 0, daily_production_logs: 0 },
  orders: [] as unknown[][],
  signals: [] as AbortSignal[],
  pageSizes: [] as number[],
  eqs: [] as Array<[string, string, unknown]>,
  serverMaxRows: Number.POSITIVE_INFINITY,
  cardRenders: { count: 0 },
}));

vi.mock("@/integrations/supabase/client", () => {
  type Table = "store_requisitions" | "production_jobs" | "daily_production_logs";
  /** Emulates the keyset window the loader applies: rows ordered by id, `id > cursor`, at most `limit` rows. */
  const chain = (table: Table) => {
    const state: { afterId: string | null; limit: number; count: boolean; eqs: Array<[string, unknown]>; ins: Array<[string, unknown[]]> } = {
      afterId: null,
      limit: Number.POSITIVE_INFINITY,
      count: false,
      eqs: [],
      ins: [],
    };
    const c: Record<string, unknown> = {};
    c.select = (_columns?: string, options?: { count?: string }) => {
      state.count = options?.count === "exact";
      return c;
    };
    c.eq = (column: string, value: unknown) => {
      h.eqs.push([table, column, value]);
      state.eqs.push([column, value]);
      return c;
    };
    c.in = (column: string, values: unknown[]) => {
      state.ins.push([column, values]);
      return c;
    };
    c.abortSignal = (signal: AbortSignal) => {
      h.signals.push(signal);
      return c;
    };
    c.gt = (_column: string, value: string) => {
      state.afterId = value;
      return c;
    };
    c.order = (...args: unknown[]) => {
      h.orders.push([table, ...args]);
      return c;
    };
    c.limit = (count: number) => {
      state.limit = count;
      h.pageSizes.push(count);
      return c;
    };
    c.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => {
      const { store_requisitions, production_jobs, daily_production_logs } = h.handlers;
      const pending =
        table === "store_requisitions" ? store_requisitions() : table === "production_jobs" ? production_jobs() : daily_production_logs();
      return pending
        .then((result) => {
          if (!Array.isArray(result.data)) return result;
          // Predicates are applied like the server would, before the cursor/count/limit. A row that does not carry the
          // column (older fixtures) is not constrained by it; fixtures that declare the column are filtered faithfully.
          const matching = (result.data as Array<{ id: string }>)
            .filter((r) => state.eqs.every(([column, value]) => !Object.prototype.hasOwnProperty.call(r, column) || (r as Record<string, unknown>)[column] === value))
            .filter((r) => state.ins.every(([column, values]) => values.includes(new Map<string, unknown>(Object.entries(r)).get(column))))
            .filter((r) => state.afterId === null || r.id > state.afterId)
            .sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
          // The API may cap a response below the requested limit (server max-rows); the exact count is still the full match.
          return { data: matching.slice(0, Math.min(state.limit, h.serverMaxRows)), error: null, count: state.count ? matching.length : null };
        })
        .then(resolve, reject);
    };
    return c;
  };
  return {
    supabase: {
      from: (table: string) => {
        const known = table as Table;
        h.calls[known] += 1;
        return chain(known);
      },
    },
  };
});

vi.mock("@/components/TopNavBar", () => ({ default: () => <nav data-testid="topnav" /> }));

// Count renders of requisition cards (the only motion.div with the card border classes).
vi.mock("framer-motion", () => {
  const passthrough = (tag: string) => {
    const Component = ({ children, className }: { children?: unknown; className?: string }) => {
      if (typeof className === "string" && className.includes("border-2")) h.cardRenders.count += 1;
      const Tag = tag as "div";
      return <Tag className={className}>{children as never}</Tag>;
    };
    return Component;
  };
  return { motion: { div: passthrough("div") } };
});

const product = (department: string) => ({ name: "Baklawa Box", department, production_department: null });

const requisition = (id: string, target: string, department: string, createdAt: string) => ({
  id,
  order_id: "order-" + id,
  target_store: target,
  status: "pending",
  created_at: createdAt,
  notes: null,
  store_requisition_items: [
    { id: "item-" + id, product_id: "p-" + id, requested_qty: 7, fulfilled_qty: 0, product: product(department) },
  ],
});

const goodReqs = (): Handler => async () => ({
  data: [
    requisition("aaaaaaaa-1", "Dispatch", "Arabic Sweets", "2026-11-29T08:00:00Z"),
    requisition("cccccccc-3", "Dispatch", "Chocolate", "2026-11-29T09:30:00Z"),
  ],
  error: null,
});
const job = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  order_id: null,
  product_id: "p-" + id,
  department: "arabic_sweets",
  canonical_department: "ARABIC_SWEETS",
  assigned_qty: 9,
  produced_qty: 0,
  status: "pending",
  created_at: "2026-11-29T09:00:00Z",
  product: product("Arabic Sweets"),
  ...over,
});
/** One open job without an order: work for stock. */
const goodJobs = (): Handler => async () => ({ data: [job("bbbbbbbb-2")], error: null });
const noJobs = (): Handler => async () => ({ data: [], error: null });
const goodLogs = (): Handler => async () => ({ data: [{ id: "log-1", produced_qty: 1200 }, { id: "log-2", produced_qty: 300 }, { id: "log-3", produced_qty: null }], error: null });
const failing = (): Handler => async () => ({ data: null, error: { message: "network down" } });

// TickerItem formats with the host locale; assert with the same formatter instead of a hard-coded separator.
const L1500 = (1500).toLocaleString();
const POLL_MS = 15_000;
const settle = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
  h.handlers.store_requisitions = goodReqs();
  h.handlers.production_jobs = goodJobs();
  h.handlers.daily_production_logs = goodLogs();
  h.calls.store_requisitions = 0;
  h.calls.production_jobs = 0;
  h.calls.daily_production_logs = 0;
  h.orders = [];
  h.signals = [];
  h.pageSizes = [];
  h.eqs = [];
  h.serverMaxRows = Number.POSITIVE_INFINITY;
  h.cardRenders.count = 0;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("AdminDepartment factory floor board", () => {
  it("keeps department matching, the urgent/standby split, oldest-first query and the produced-today total", async () => {
    render(<AdminDepartment />);
    await settle(0);

    // Arabic Sweets tab by default: one urgent (requisition) and one standby (job without an order); the Chocolate one is filtered out.
    expect(screen.getByText("URGENT REQUIREMENTS").parentElement?.textContent).toContain("1");
    expect(screen.getByText("STANDBY LOG").parentElement?.textContent).toContain("1");
    expect(screen.getByText("AAAAAAAA")).toBeTruthy();
    expect(screen.getByText("BBBBBBBB")).toBeTruthy();
    expect(screen.queryByText("CCCCCCCC")).toBeNull();
    // 1200 + 300 + null(0)
    expect(screen.getByText(L1500)).toBeTruthy();
    // Rows are read to completion by primary key; the oldest-first display order is applied client-side (test below).
    expect(h.orders).toContainEqual(["store_requisitions", "id", { ascending: true }]);
  });

  it("lists open production jobs: order work as urgent, stock work as standby, closed jobs not at all", async () => {
    h.handlers.store_requisitions = async () => ({ data: [], error: null });
    h.handlers.production_jobs = async () => ({
      data: [
        job("aaaaaaaa-1", { order_id: "order-1", status: "in_production", assigned_qty: 20, produced_qty: 5 }),
        job("bbbbbbbb-2"),
        job("cccccccc-3", { status: "completed" }),
        job("dddddddd-4", { department: "chocolate", canonical_department: null, product: null }),
        job("eeeeeeee-5", { department: "CHOCOLATES_CONFECTIONERY", canonical_department: "CHOCOLATES_CONFECTIONERY" }),
      ],
      error: null,
    });
    render(<AdminDepartment />);
    await settle(0);

    expect(screen.getByText("URGENT REQUIREMENTS").parentElement?.textContent).toBe("URGENT REQUIREMENTS1");
    expect(screen.getByText("STANDBY LOG").parentElement?.textContent).toBe("STANDBY LOG1");
    expect(screen.getByText("AAAAAAAA")).toBeTruthy();
    expect(screen.getByText("5 / 20")).toBeTruthy();
    expect(screen.getByText("BBBBBBBB")).toBeTruthy();
    expect(screen.queryByText("CCCCCCCC")).toBeNull();

    act(() => {
      screen.getByText("Chocolate").click();
    });
    expect(screen.getByText("DDDDDDDD")).toBeTruthy();
    expect(screen.getByText("EEEEEEEE")).toBeTruthy();
    expect(screen.queryByText("BBBBBBBB")).toBeNull();
  });

  it("does not present unreadable production jobs as an empty queue", async () => {
    h.handlers.store_requisitions = async () => ({ data: [], error: null });
    h.handlers.production_jobs = failing();
    render(<AdminDepartment />);
    await settle(0);
    expect(screen.getAllByText("Production jobs could not be loaded.")).toHaveLength(2);
    expect(screen.queryByText("No standby production tasks.")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("unavailable: production jobs");
  });

  it("shows ready production jobs even when requisitions cannot be read", async () => {
    h.handlers.store_requisitions = failing();
    h.handlers.production_jobs = async () => ({ data: [job("aaaaaaaa-1", { order_id: "order-1" })], error: null });
    render(<AdminDepartment />);
    await settle(0);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("AAAAAAAA")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("unavailable: requisitions");
    expect(screen.getByText("Requisitions could not be loaded.")).toBeTruthy();
    expect(screen.queryByText("No standby production tasks.")).toBeNull();
  });

  it("lists the oldest requisition first, whatever order the server pages return", async () => {
    h.handlers.store_requisitions = async () => ({
      data: [
        { ...requisition("aaaaaaaa-1", "Dispatch", "Arabic Sweets", "2026-11-29T09:00:00Z") }, // newer, lower id
        { ...requisition("zzzzzzzz-2", "Dispatch", "Arabic Sweets", "2026-11-29T07:00:00Z") }, // older, higher id
        { ...requisition("mmmmmmmm-3", "Dispatch", "Arabic Sweets", null as unknown as string) }, // no timestamp: last
      ],
      error: null,
    });
    render(<AdminDepartment />);
    await settle(0);
    const text = document.body.textContent ?? "";
    expect(text.indexOf("ZZZZZZZZ")).toBeGreaterThan(-1);
    expect(text.indexOf("ZZZZZZZZ")).toBeLessThan(text.indexOf("AAAAAAAA"));
    expect(text.indexOf("AAAAAAAA")).toBeLessThan(text.indexOf("MMMMMMMM"));
  });

  it("does not re-render requisition cards on the one-second clock tick, while the clock keeps advancing", async () => {
    render(<AdminDepartment />);
    await settle(0);
    const before = h.cardRenders.count;
    const clockBefore = screen.getByText(/Department Queue/).textContent;

    await settle(5_000); // five clock ticks, well inside one 15 s poll interval

    expect(h.cardRenders.count).toBe(before);
    expect(screen.getByText(/Department Queue/).textContent).not.toBe(clockBefore);
  });

  it("never overlaps polls: a slow request inside the deadline is not joined by new requests", async () => {
    let release: (value: Result) => void = () => {};
    h.handlers.store_requisitions = () => new Promise<Result>((resolve) => { release = resolve; });
    render(<AdminDepartment />);
    await settle(0);
    expect(h.calls.store_requisitions).toBe(1);

    await settle(9_000); // still inside the 10 s deadline; the 15 s tick has not fired yet
    expect(h.calls.store_requisitions).toBe(1);

    release({ data: [], error: null });
    await settle(0);
    await settle(POLL_MS);
    expect(h.calls.store_requisitions).toBe(2);
  });

  it("a permanently stalled requisitions request cannot block all future polling", async () => {
    h.handlers.production_jobs = noJobs();
    let attempt = 0;
    h.handlers.store_requisitions = () => {
      attempt += 1;
      return attempt === 1 ? new Promise<Result>(() => {}) : goodReqs()();
    };
    render(<AdminDepartment />);
    await settle(0);
    expect(h.calls.store_requisitions).toBe(1);
    // First load is stuck; before the deadline it is still the loading state.
    expect(screen.queryByRole("alert")).toBeNull();

    await settle(10_000); // deadline elapses: the cycle is abandoned and its network calls are aborted
    expect(h.signals[0]?.aborted).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/unable to load/i);

    await settle(POLL_MS); // next tick starts a fresh cycle and recovers
    expect(h.calls.store_requisitions).toBe(2);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("AAAAAAAA")).toBeTruthy();
  });

  it("a late response from a timed-out cycle cannot overwrite newer authoritative data", async () => {
    let releaseStale: (value: Result) => void = () => {};
    let attempt = 0;
    h.handlers.store_requisitions = () => {
      attempt += 1;
      return attempt === 1 ? new Promise<Result>((resolve) => { releaseStale = resolve; }) : goodReqs()();
    };
    render(<AdminDepartment />);
    await settle(0);
    await settle(10_000 + POLL_MS); // cycle 1 times out; cycle 2 (good data) publishes
    expect(screen.getByText("AAAAAAAA")).toBeTruthy();

    // The abandoned cycle finally answers with different (older) data.
    releaseStale({
      data: [requisition("zzzzzzzz-9", "Dispatch", "Arabic Sweets", "2026-11-28T08:00:00Z")],
      error: null,
    });
    await settle(0);

    expect(screen.getByText("AAAAAAAA")).toBeTruthy();
    expect(screen.queryByText("ZZZZZZZZ")).toBeNull();
  });

  it("shows an unavailable initial production total as unavailable, not as a genuine zero", async () => {
    h.handlers.daily_production_logs = failing();
    render(<AdminDepartment />);
    await settle(0);

    expect(screen.queryByText("0")).toBeNull();
    expect(screen.queryByText("0%")).toBeNull();
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(2);

    h.handlers.daily_production_logs = goodLogs();
    await settle(POLL_MS);
    expect(screen.getByText(L1500)).toBeTruthy();
  });

  it("still shows a genuine zero when production is read successfully and is empty", async () => {
    h.handlers.daily_production_logs = async () => ({ data: [], error: null });
    render(<AdminDepartment />);
    await settle(0);
    expect(screen.getByText("0")).toBeTruthy();
    expect(screen.getByText("0%")).toBeTruthy();
  });

  it("does not poll while the page is hidden and refreshes immediately when it becomes visible", async () => {
    const hidden = vi.spyOn(document, "hidden", "get");
    onTestFinished(() => hidden.mockRestore());
    hidden.mockReturnValue(false);
    render(<AdminDepartment />);
    await settle(0);
    expect(h.calls.store_requisitions).toBe(1);

    hidden.mockReturnValue(true);
    await settle(POLL_MS * 3);
    expect(h.calls.store_requisitions).toBe(1);

    hidden.mockReturnValue(false);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(h.calls.store_requisitions).toBe(2);
  });

  it("keeps the last good data visible, and says so, when a later poll fails; recovers on the next success", async () => {
    render(<AdminDepartment />);
    await settle(0);
    expect(screen.getByText("AAAAAAAA")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();

    h.handlers.store_requisitions = failing();
    h.handlers.daily_production_logs = failing();
    await settle(POLL_MS);

    expect(screen.getByText("AAAAAAAA")).toBeTruthy();
    expect(screen.getByText(L1500)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/last updated/i);

    h.handlers.store_requisitions = goodReqs();
    h.handlers.daily_production_logs = goodLogs();
    await settle(POLL_MS);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps a good requisition list and flags the delay when only the production total fails", async () => {
    render(<AdminDepartment />);
    await settle(0);
    h.handlers.daily_production_logs = failing();
    await settle(POLL_MS);
    expect(screen.getByText("AAAAAAAA")).toBeTruthy();
    expect(screen.getByText(L1500)).toBeTruthy();
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("does not present a failed first load as an empty queue", async () => {
    h.handlers.production_jobs = noJobs();
    h.handlers.store_requisitions = failing();
    render(<AdminDepartment />);
    await settle(0);

    expect(screen.queryByText("No urgent requirements.")).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/unable to load/i);

    h.handlers.store_requisitions = goodReqs();
    await settle(POLL_MS);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("AAAAAAAA")).toBeTruthy();
  });

  it("stops polling after unmount", async () => {
    const { unmount } = render(<AdminDepartment />);
    await settle(0);
    unmount();
    const calls = h.calls.store_requisitions;
    await settle(POLL_MS * 3);
    expect(h.calls.store_requisitions).toBe(calls);
  });

  describe("lifecycle ownership", () => {
    it("unmount aborts the active request and a late response cannot publish or restart polling", async () => {
      let release: (value: Result) => void = () => {};
      h.handlers.store_requisitions = () => new Promise<Result>((resolve) => { release = resolve; });
      const { unmount } = render(<AdminDepartment />);
      await settle(0);
      expect(h.signals[0]?.aborted).toBe(false);

      unmount();
      expect(h.signals.every((signal) => signal.aborted)).toBe(true);

      const calls = h.calls.store_requisitions;
      release({ data: [requisition("aaaaaaaa-1", "Dispatch", "Arabic Sweets", "2026-11-29T08:00:00Z")], error: null });
      await settle(POLL_MS * 3);
      expect(h.calls.store_requisitions).toBe(calls);
    });

    it("a timed-out cycle never starts a later production query when it eventually settles", async () => {
      let release: (value: Result) => void = () => {};
      h.handlers.store_requisitions = () => new Promise<Result>((resolve) => { release = resolve; });
      render(<AdminDepartment />);
      await settle(0);
      expect(h.calls.daily_production_logs).toBe(1); // both datasets start together

      await settle(10_000); // deadline
      release(await goodReqs()());
      await settle(0);
      expect(h.calls.daily_production_logs).toBe(1); // no continuation from the expired cycle
    });

    it("is safe under React StrictMode: the simulated unmount cancels its cycle, ownership is not leaked", async () => {
      render(
        <StrictMode>
          <AdminDepartment />
        </StrictMode>,
      );
      await settle(0);
      // Mount 1 was cancelled by StrictMode's cleanup; mount 2 owns the live cycle.
      expect(h.signals.some((s) => s.aborted)).toBe(true);
      expect(screen.getByText("AAAAAAAA")).toBeTruthy();

      const before = { ...h.calls };
      await settle(POLL_MS);
      expect(h.calls.store_requisitions - before.store_requisitions).toBe(1); // a single interval survives, not two
      expect(h.calls.daily_production_logs - before.daily_production_logs).toBe(1);
    });
  });

  describe("freshness and reporting date", () => {
    it("reports freshness per dataset: a production failure does not mark requisitions as delayed", async () => {
      render(<AdminDepartment />);
      await settle(0);
      h.handlers.daily_production_logs = failing();
      await settle(POLL_MS);
      const text = screen.getByRole("status").textContent ?? "";
      expect(text).toMatch(/production total \(last updated/i);
      expect(text).not.toMatch(/requisitions/i);

      h.handlers.store_requisitions = failing();
      await settle(POLL_MS);
      expect(screen.getByRole("status").textContent).toMatch(/requisitions \(last updated/i);
    });

    it("does not show yesterday's production total as Produced Today after a failed refresh across the date rollover", async () => {
      vi.setSystemTime(new Date("2026-11-29T23:59:50Z"));
      // One dated fixture for BOTH reporting days; the mock applies the log_date predicate like the server.
      const datedLogs: Handler = async () => ({
        data: [
          { id: "d29-a", log_date: "2026-11-29", produced_qty: 1200 },
          { id: "d29-b", log_date: "2026-11-29", produced_qty: 300 },
          { id: "d30-a", log_date: "2026-11-30", produced_qty: 40 },
        ],
        error: null,
      });
      h.handlers.daily_production_logs = datedLogs;
      render(<AdminDepartment />);
      await settle(0);
      expect(screen.getByText(L1500)).toBeTruthy();

      h.handlers.daily_production_logs = failing();
      await settle(POLL_MS); // now 2026-11-30T00:00:05Z, a new UTC reporting date
      expect(screen.queryByText(L1500)).toBeNull();
      expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(1);
      // the hidden total is reported as unavailable, not as "showing the last update"
      const banner = screen.getByRole("status").textContent ?? "";
      expect(banner).toMatch(/unavailable: today's production total/i);
      expect(banner).not.toMatch(/showing the last update/i);

      h.eqs = [];
      h.handlers.daily_production_logs = datedLogs; // recovery: the SAME fixture, so only the requested date can select the 40
      await settle(POLL_MS);
      expect(screen.getByText("40")).toBeTruthy();
      expect(screen.queryByText(L1500)).toBeNull(); // the 29th's rows must not leak into the 30th's total
      // the successful recovery query itself asked for the NEW reporting date, and only that date
      const logDates = h.eqs.filter(([table, column]) => table === "daily_production_logs" && column === "log_date").map(([, , value]) => value);
      expect(logDates.length).toBeGreaterThan(0);
      expect(logDates.every((value) => value === "2026-11-30")).toBe(true);
    });
  });

  describe("data completeness (no implicit server row cap)", () => {
    const logs = (n: number): Handler => async () => ({
      data: Array.from({ length: n }, (_, i) => ({ id: "log-" + String(i).padStart(5, "0"), produced_qty: 1 })),
      error: null,
    });

    it.each([
      [249, 1],
      [250, 2], // exactly one full page: a second request proves nothing was cut
      [251, 2],
      [1200, 5],
    ])("sums all %i production rows using %i page request(s)", async (n, pages) => {
      h.handlers.daily_production_logs = logs(n);
      render(<AdminDepartment />);
      await settle(0);
      expect(h.calls.daily_production_logs).toBe(pages);
      expect(screen.getByText(n.toLocaleString())).toBeTruthy();
      expect(Math.max(...h.pageSizes)).toBeLessThanOrEqual(250);
    });

    it("reads a requisition queue larger than one page completely", async () => {
      h.handlers.store_requisitions = async () => ({
        data: Array.from({ length: 600 }, (_, i) =>
          requisition("r-" + String(i).padStart(4, "0"), "Dispatch", "Arabic Sweets", "2026-11-29T08:00:00Z"),
        ),
        error: null,
      });
      render(<AdminDepartment />);
      await settle(0);
      expect(h.calls.store_requisitions).toBe(3); // 250 + 250 + 100
      expect(screen.getByText("URGENT REQUIREMENTS").parentElement?.textContent).toContain("600");
    });

    it("never shows a partial total: a failing later page keeps the previous value", async () => {
      let call = 0;
      h.handlers.daily_production_logs = async () => {
        call += 1;
        return call === 2 ? { data: null, error: { message: "page 2 failed" } } : logs(600)();
      };
      render(<AdminDepartment />);
      await settle(0);
      expect(screen.queryByText("250")).toBeNull();
      expect(screen.queryByText("500")).toBeNull();
      expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByRole("status").textContent).toMatch(/production total/i);
    });
  });

  describe("independent completeness proof and cancellation between pages", () => {
    const logRows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: "log-" + String(i).padStart(5, "0"), produced_qty: 1 }));
    const pagedLogs = (n: number): Handler => async () => ({ data: logRows(n), error: null });

    it("a server limit below the page size (100 < 250) is detected: no partial production total is shown", async () => {
      h.serverMaxRows = 100;
      h.handlers.daily_production_logs = pagedLogs(400);
      render(<AdminDepartment />);
      await settle(0);
      expect(screen.queryByText("100")).toBeNull();
      expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByRole("status").textContent).toMatch(/production total/i);
    });

    it("a server limit below the page size is detected for requisitions: the first load fails loudly, not as a short queue", async () => {
      h.handlers.production_jobs = noJobs();
      h.serverMaxRows = 100;
      h.handlers.store_requisitions = async () => ({
        data: Array.from({ length: 300 }, (_, i) =>
          requisition("r-" + String(i).padStart(4, "0"), "Dispatch", "Arabic Sweets", "2026-11-29T08:00:00Z"),
        ),
        error: null,
      });
      render(<AdminDepartment />);
      await settle(0);
      expect(screen.getByRole("alert").textContent).toMatch(/unable to load/i);
    });

    it("keeps the previous complete total when a later read is truncated by a server limit", async () => {
      render(<AdminDepartment />);
      await settle(0);
      expect(screen.getByText(L1500)).toBeTruthy();
      h.serverMaxRows = 1;
      await settle(POLL_MS);
      expect(screen.getByText(L1500)).toBeTruthy();
      expect(screen.getByRole("status").textContent).toMatch(/production total \(last updated/i);
    });

    it("unmount between pages: the next page is never requested even if the in-flight page later returns", async () => {
      let n = 0;
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => { release = resolve; });
      h.handlers.daily_production_logs = async () => {
        n += 1;
        if (n === 1) await gate; // page 1 ignores cancellation and returns late
        return { data: logRows(600), error: null };
      };
      const { unmount } = render(<AdminDepartment />);
      await settle(0);
      unmount();
      release();
      await settle(0);
      expect(h.calls.daily_production_logs).toBe(1);
    });

    it("an expired multi-page read starts no further page when a stalled page eventually succeeds, and the next cycle recovers", async () => {
      let n = 0;
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => { release = resolve; });
      h.handlers.daily_production_logs = async () => {
        n += 1;
        if (n === 2) await gate; // page 2 of cycle 1 stalls past the deadline
        return { data: logRows(600), error: null };
      };
      render(<AdminDepartment />);
      await settle(0);
      expect(h.calls.daily_production_logs).toBe(2); // pages 1 and 2 requested
      await settle(10_000); // deadline: cycle 1 expires
      expect(screen.getByRole("status").textContent).toMatch(/production total/i);

      release(); // the stalled transport now returns successfully
      await settle(0);
      expect(h.calls.daily_production_logs).toBe(2); // page 3 never started
      expect(screen.queryByText("600")).toBeNull(); // and nothing stale was published

      await settle(POLL_MS); // next tick: a fresh cycle reads all three pages (3 requests)
      expect(h.calls.daily_production_logs).toBe(2 + 3);
      expect(screen.getByText("600")).toBeTruthy();
    });

    it("flips the reporting day exactly at UTC midnight, not at the next poll", async () => {
      vi.setSystemTime(new Date("2026-11-29T23:59:50Z"));
      render(<AdminDepartment />);
      await settle(0);
      expect(screen.getByText(L1500)).toBeTruthy();

      await settle(11_000); // 00:00:01 UTC; the 15 s poll has not fired yet
      expect(h.calls.daily_production_logs).toBe(1);
      expect(screen.queryByText(L1500)).toBeNull();
      expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("review hardening", () => {
    it("a failed FIRST load keeps the account navigation available", async () => {
      h.handlers.production_jobs = noJobs();
      h.handlers.store_requisitions = failing();
      render(<AdminDepartment />);
      await settle(0);
      expect(screen.getByRole("alert")).toBeTruthy();
      expect(screen.getByTestId("topnav")).toBeTruthy();
    });

    it("a visibility refresh requested while a cycle is active is retained and runs when the cycle releases (no overlap)", async () => {
      let release: (value: Result) => void = () => {};
      let n = 0;
      h.handlers.store_requisitions = () => (++n === 1 ? new Promise<Result>((resolve) => { release = resolve; }) : goodReqs()());
      render(<AdminDepartment />);
      await settle(0);
      expect(h.calls.store_requisitions).toBe(1);

      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange")); // tab shown while the first cycle is still running
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(h.calls.store_requisitions).toBe(1); // not joined: no overlapping request

      release(await goodReqs()());
      await settle(0);
      expect(h.calls.store_requisitions).toBe(2); // the retained request ran immediately, not at the next poll
    });

    it("a failed later page keeps the previously published total", async () => {
      render(<AdminDepartment />);
      await settle(0);
      expect(screen.getByText(L1500)).toBeTruthy(); // known good total
      let page = 0;
      h.handlers.daily_production_logs = async () => {
        page += 1;
        return page === 2
          ? { data: null, error: { message: "page 2 failed" } }
          : { data: Array.from({ length: 600 }, (_, i) => ({ id: "x-" + String(i).padStart(5, "0"), produced_qty: 1 })), error: null };
      };
      await settle(POLL_MS);
      expect(screen.getByText(L1500)).toBeTruthy(); // preserved, not replaced by a partial total
      expect(screen.getByRole("status").textContent).toMatch(/production total \(last updated/i);
    });

    it("recovers the reporting day when the wall clock is corrected backwards before midnight", async () => {
      vi.setSystemTime(new Date("2026-11-29T23:59:50Z"));
      render(<AdminDepartment />);
      await settle(0);
      expect(screen.getByText(L1500)).toBeTruthy();
      h.handlers.daily_production_logs = failing(); // refreshes cannot rescue the display: only the day flip can hide it

      await settle(5_000); // 23:59:55
      vi.setSystemTime(new Date("2026-11-29T23:58:55Z")); // clock stepped back one minute
      await settle(5_100); // the midnight timer wakes on the same UTC day and must re-arm, not give up
      expect(screen.getByText(L1500)).toBeTruthy();

      await settle(70_000); // real midnight passes
      expect(screen.queryByText(L1500)).toBeNull();
    });
  });

  describe("filter-faithful reads and refresh edge cases", () => {
    it("asks the server for the pending requisitions and the CURRENT reporting date only (the mock enforces both predicates)", async () => {
      vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
      h.handlers.store_requisitions = async () => ({
        data: [
          { ...requisition("aaaaaaaa-1", "Dispatch", "Arabic Sweets", "2026-11-29T08:00:00Z"), status: "pending" },
          { ...requisition("bbbbbbbb-2", "Dispatch", "Arabic Sweets", "2026-11-29T08:30:00Z"), status: "fulfilled" },
        ],
        error: null,
      });
      h.handlers.production_jobs = async () => ({ data: [], error: null });
      h.handlers.daily_production_logs = async () => ({
        data: [
          { id: "d1-a", log_date: "2026-11-28", produced_qty: 900 },
          { id: "d2-a", log_date: "2026-11-29", produced_qty: 40 },
          { id: "d2-b", log_date: "2026-11-29", produced_qty: 2 },
        ],
        error: null,
      });
      render(<AdminDepartment />);
      await settle(0);
      expect(screen.getByText("AAAAAAAA")).toBeTruthy();
      expect(screen.queryByText("BBBBBBBB")).toBeNull(); // non-pending row excluded by the status predicate
      expect(screen.getByText("42")).toBeTruthy(); // only 2026-11-29 rows (40 + 2), not 900
      expect(screen.queryByText("942")).toBeNull();
    });

    it("a visibility refresh queued during a cycle is NOT replayed if the tab is hidden again by the time the cycle ends", async () => {
      const hidden = vi.spyOn(document, "hidden", "get");
      onTestFinished(() => hidden.mockRestore());
      hidden.mockReturnValue(false);
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let n = 0;
      h.handlers.store_requisitions = async () => {
        n += 1;
        if (n === 1) await gate;
        return { data: [], error: null };
      };
      render(<AdminDepartment />);
      await settle(0);
      expect(h.calls.store_requisitions).toBe(1);

      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange")); // visible while the first cycle is still running: queued
        await vi.advanceTimersByTimeAsync(0);
      });
      hidden.mockReturnValue(true); // hidden again before the cycle finishes
      release();
      await settle(0);
      expect(h.calls.store_requisitions).toBe(1); // no replay while hidden

      hidden.mockReturnValue(false);
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(h.calls.store_requisitions).toBe(2); // visible again: refreshes immediately
    });

    it("a visible poll reconciles the reporting day after a forward wall-clock correction", async () => {
      vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
      render(<AdminDepartment />);
      await settle(0);
      expect(screen.getByText(L1500)).toBeTruthy();
      h.handlers.daily_production_logs = failing(); // only the day flip can hide yesterday's total

      vi.setSystemTime(new Date("2026-11-30T10:00:00Z")); // the clock jumps a day forward; the midnight timer is far behind
      await settle(POLL_MS); // next visible poll must notice the new UTC day without waiting for the old timer
      expect(screen.queryByText(L1500)).toBeNull();
    });
  });
});
