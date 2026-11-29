import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
    daily_production_logs: (() => Promise.resolve({ data: null, error: null })) as () => Promise<{ data: unknown; error: unknown }>,
  },
  calls: { store_requisitions: 0, daily_production_logs: 0 },
  orders: [] as unknown[][],
  signals: [] as AbortSignal[],
  cardRenders: { count: 0 },
}));

vi.mock("@/integrations/supabase/client", () => {
  type Table = "store_requisitions" | "daily_production_logs";
  const chain = (table: Table) => {
    const c: Record<string, unknown> = {};
    c.select = () => c;
    c.eq = () => c;
    c.abortSignal = (signal: AbortSignal) => {
      h.signals.push(signal);
      return c;
    };
    c.order = (...args: unknown[]) => {
      h.orders.push([table, ...args]);
      return c;
    };
    c.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => {
      const handler = table === "store_requisitions" ? h.handlers.store_requisitions : h.handlers.daily_production_logs;
      return handler().then(resolve, reject);
    };
    return c;
  };
  return {
    supabase: {
      from: (table: string) => {
        const known: Table = table === "store_requisitions" ? "store_requisitions" : "daily_production_logs";
        h.calls[known] += 1;
        return chain(known);
      },
    },
  };
});

vi.mock("@/components/TopNavBar", () => ({ default: () => null }));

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
    requisition("bbbbbbbb-2", "stock", "Arabic Sweets", "2026-11-29T09:00:00Z"),
    requisition("cccccccc-3", "Dispatch", "Chocolate", "2026-11-29T09:30:00Z"),
  ],
  error: null,
});
const goodLogs = (): Handler => async () => ({ data: [{ produced_qty: 1200 }, { produced_qty: 300 }, { produced_qty: null }], error: null });
const failing = (): Handler => async () => ({ data: null, error: { message: "network down" } });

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
  h.handlers.daily_production_logs = goodLogs();
  h.calls.store_requisitions = 0;
  h.calls.daily_production_logs = 0;
  h.orders = [];
  h.signals = [];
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

    // Arabic Sweets tab by default: one urgent (Dispatch) and one standby (stock); the Chocolate one is filtered out.
    expect(screen.getByText("URGENT REQUIREMENTS").parentElement?.textContent).toContain("1");
    expect(screen.getByText("STANDBY LOG").parentElement?.textContent).toContain("1");
    expect(screen.getByText("AAAAAAAA")).toBeTruthy();
    expect(screen.getByText("BBBBBBBB")).toBeTruthy();
    expect(screen.queryByText("CCCCCCCC")).toBeNull();
    // 1200 + 300 + null(0)
    expect(screen.getByText("1,500")).toBeTruthy();
    // Oldest requisition first is a query-level contract and must be preserved.
    expect(h.orders).toContainEqual(["store_requisitions", "created_at", { ascending: true }]);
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

  it("a permanently stalled request (e.g. auth acquisition never settles) cannot block all future polling", async () => {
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
    expect(screen.getByText("1,500")).toBeTruthy();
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
    hidden.mockRestore();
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
    expect(screen.getByText("1,500")).toBeTruthy();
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
    expect(screen.getByText("1,500")).toBeTruthy();
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("does not present a failed first load as an empty queue", async () => {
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
});
