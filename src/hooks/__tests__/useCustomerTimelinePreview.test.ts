import type { SupabaseClient } from "@supabase/supabase-js";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Rows the fake PostgREST serves; tests replace/mutate it. */
type Row = {
  id: string;
  order_id: string;
  created_at: string;
  event_type: string;
  entity_type: string;
  entity_id: string;
  customer_id: null;
  queue_item_id: null;
  actor_id: null;
  actor_role: null;
  actor_department: null;
  visibility: string;
  severity: string;
  title: string;
  message: string | null;
  reason_code: null;
  reason_text: null;
  metadata: Record<string, unknown>;
  correlation_id: string;
  idempotency_key: null;
};

const world = vi.hoisted(() => ({
  rows: [] as unknown[],
  serverMaxRows: Number.POSITIVE_INFINITY,
  requests: [] as number[],
  requestOrders: [] as string[],
  signals: [] as AbortSignal[],
  onRequest: null as null | ((n: number) => void),
  gate: null as null | ((orderId: string) => Promise<void> | void),
}));

/** Emulates PostgREST: eq(order_id), not(created_at is null), keyset or(), order, limit, server max-rows, exact count. */
function makeBuilder() {
  const st: { orderId?: string; isNull: boolean; after?: { ts: string; id: string }; limit: number } = { isNull: false, limit: Infinity };
  const c: Record<string, unknown> = {};
  c.select = () => c;
  c.eq = (_col: string, v: string) => {
    st.orderId = v;
    return c;
  };
  c.abortSignal = (signal: AbortSignal) => {
    world.signals.push(signal);
    return c;
  };
  c.not = () => c;
  c.is = () => {
    st.isNull = true;
    return c;
  };
  c.gt = () => c;
  c.or = (f: string) => {
    const m = /created_at\.gt\.([^,]+),and\(created_at\.eq\.[^,]+,id\.gt\.(.+)\)$/.exec(f);
    if (!m) throw new Error("unexpected keyset filter " + f);
    st.after = { ts: m[1], id: m[2] };
    return c;
  };
  c.order = () => c;
  c.limit = (n: number) => {
    st.limit = n;
    return c;
  };
  c.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => {
    world.requests.push(world.requests.length + 1);
    world.requestOrders.push(st.orderId ?? "");
    world.onRequest?.(world.requests.length);
    const run = async () => {
      if (world.gate && st.orderId) await world.gate(st.orderId);
      const all = (world.rows as Row[]).filter((r) => (st.orderId ? r.order_id === st.orderId : true));
      const matching = st.isNull
        ? []
        : all
            .filter((r) => {
              if (!st.after) return true;
              const t = Date.parse(r.created_at) - Date.parse(st.after.ts);
              return t > 0 || (t === 0 && r.id > st.after.id);
            })
            .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || (a.id < b.id ? -1 : 1));
      return {
        data: matching.slice(0, Math.min(st.limit, world.serverMaxRows)),
        error: null,
        count: matching.length,
      };
    };
    return run().then(resolve, reject);
  };
  return c;
}

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => makeBuilder() } }));

import {
  loadAllOrderEvents,
  TIMELINE_MAX_EVENTS,
  TIMELINE_PAGE_SIZE,
  useCustomerTimelinePreview,
} from "../useCustomerTimelinePreview";

const ORDER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const BASE = Date.parse("2026-11-01T00:00:00Z");
const db = { from: () => makeBuilder() } as unknown as SupabaseClient;

const pad = (i: number) => String(i).padStart(6, "0");
let counter = 0;
function event(i: number, over: Partial<Row> = {}): Row {
  counter += 1;
  return {
    id: `ev-${pad(i)}-${counter}`,
    order_id: ORDER,
    created_at: new Date(BASE + i * 1000).toISOString(),
    event_type: "queue_acknowledged",
    entity_type: "order",
    entity_id: ORDER,
    customer_id: null,
    queue_item_id: null,
    actor_id: null,
    actor_role: null,
    actor_department: null,
    visibility: "internal",
    severity: "info",
    title: "Queue item acknowledged",
    message: null,
    reason_code: null,
    reason_text: null,
    metadata: { queueType: "production_queue" },
    correlation_id: "c",
    idempotency_key: null,
    ...over,
  };
}
const filler = (n: number) => Array.from({ length: n }, (_, i) => event(i));
const milestone = (i: number, m: string, over: Partial<Row> = {}) =>
  event(i, { event_type: "queue_completed", metadata: { queueType: "production_queue", customerMilestone: m }, ...over });

beforeEach(() => {
  world.rows = [];
  world.serverMaxRows = Number.POSITIVE_INFINITY;
  world.requests = [];
  world.requestOrders = [];
  world.signals = [];
  world.onRequest = null;
  world.gate = null;
  counter = 0;
});
afterEach(() => vi.useRealTimers());

describe("loadAllOrderEvents — completeness and ceiling", () => {
  const P = TIMELINE_PAGE_SIZE;
  it.each([0, 1, P - 1, P, P + 1, P * 3])("returns all %i events (below / at / above the page size)", async (n) => {
    world.rows = filler(n);
    const rows = await loadAllOrderEvents(db, ORDER);
    expect(rows).toHaveLength(n);
    expect(new Set(rows.map((r) => r.id)).size).toBe(n); // no duplicates
  });

  it.each([
    [TIMELINE_MAX_EVENTS - 1, true],
    [TIMELINE_MAX_EVENTS, true], // exactly at the ceiling is allowed
    [TIMELINE_MAX_EVENTS + 1, false], // one over fails loudly
  ])("%i events at the ceiling boundary: complete=%s", async (n, ok) => {
    world.rows = filler(n);
    if (ok) {
      expect(await loadAllOrderEvents(db, ORDER)).toHaveLength(n);
    } else {
      await expect(loadAllOrderEvents(db, ORDER)).rejects.toThrow(/more than 5000/);
    }
  });

  it("events sharing ONE created_at (nonsequential ids) are paged by the id tiebreaker: each returned exactly once across page boundaries", async () => {
    const n = P * 2 + 37;
    const sameInstant = new Date(BASE).toISOString();
    // ids are deliberately not in insertion order, so only the (created_at, id) keyset can walk them without gaps or repeats
    const ids = Array.from({ length: n }, (_, i) => `tie-${pad((i * 7919) % n)}`);
    world.rows = ids.map((id, i) => ({ ...event(i), id, created_at: sameInstant }));
    const rows = await loadAllOrderEvents(db, ORDER);
    expect(rows).toHaveLength(n);
    expect(new Set(rows.map((r) => r.id)).size).toBe(n);
    expect(new Set(rows.map((r) => r.id))).toEqual(new Set(ids));
    expect(world.requests.length).toBeGreaterThan(2); // really crossed page boundaries
  });

  it("fails loudly when the server's effective row limit is below the page size (silent truncation)", async () => {
    world.rows = filler(300);
    world.serverMaxRows = 100; // short page would otherwise look like "the end"
    await expect(loadAllOrderEvents(db, ORDER)).rejects.toThrow(/incomplete: received 100 of 300/);
  });

  it("rejects a row that belongs to another order (order isolation)", async () => {
    world.rows = [...filler(3), event(99, { order_id: OTHER })];
    // The fake honours eq(order_id), so force a leak by bypassing the filter.
    const leaky = { from: () => { const b = makeBuilder(); (b as { eq: unknown }).eq = () => b; return b; } } as unknown as SupabaseClient;
    await expect(loadAllOrderEvents(leaky, ORDER)).rejects.toThrow(/another order/);
  });

  it("does not return events of other orders", async () => {
    world.rows = [...filler(5), event(50, { order_id: OTHER }), event(51, { order_id: OTHER })];
    expect(await loadAllOrderEvents(db, ORDER)).toHaveLength(5);
  });
});

describe("loadAllOrderEvents — concurrent inserts during the read", () => {
  it("an event committed AHEAD of the cursor mid-read is included once, never duplicated", async () => {
    world.rows = filler(1200);
    world.onRequest = (n) => {
      if (n === 2) world.rows.push(event(5000)); // newest event arrives while paging
    };
    const rows = await loadAllOrderEvents(db, ORDER);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    expect(rows.length).toBe(1201);
  });

  it("an event back-dated BEHIND the cursor mid-read neither duplicates nor drops other rows", async () => {
    world.rows = filler(1200);
    world.onRequest = (n) => {
      if (n === 2) world.rows.push(event(-10)); // sorts before everything already read
    };
    const rows = await loadAllOrderEvents(db, ORDER);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length); // an offset reader would repeat a row here
    expect(rows).toHaveLength(1200); // the late back-dated row is not visible to this snapshot (documented limitation)
  });
});

describe("useCustomerTimelinePreview — business outcomes beyond the original 500-row cap", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-29T12:00:00Z"));
  });

  const load = async (orderId = ORDER) => {
    const hook = renderHook(() => useCustomerTimelinePreview());
    await act(async () => {
      await hook.result.current.loadByOrderId(orderId);
    });
    return hook;
  };

  it("a delivery event after the 500th row changes the projected status (the old cap would have hidden it)", async () => {
    // 600 acknowledged events, then the delivery milestone as event #601 (ten days ago: support window over).
    world.rows = [...filler(600), milestone(601, "delivered", { created_at: "2026-11-10T00:00:00Z" })];
    const { result } = await load();
    expect(result.current.error).toBeNull();
    expect(result.current.projection?.currentStatus).toBe("delivered");
    expect(result.current.projection?.derivedFromEventCount).toBe(601);
    // Control: the SAME data cut at the old 500-row cap would have projected a lower status.
    const { projectCustomerTimelineFromEvents } = await import("@/lib/customer-timeline");
    const oldCap = (world.rows as Row[])
      .slice(0, 500)
      .map((r) => ({
        id: r.id, eventType: r.event_type, entityType: r.entity_type, entityId: r.entity_id, orderId: r.order_id,
        customerId: null, queueItemId: null, actorId: null, actorRole: null, actorDepartment: null,
        visibility: r.visibility, severity: r.severity, title: r.title, message: r.message, reasonCode: null,
        reasonText: null, metadata: r.metadata, correlationId: r.correlation_id, idempotencyKey: null, createdAt: r.created_at,
      })) as never;
    expect(projectCustomerTimelineFromEvents({ orderId: ORDER, events: oldCap }).currentStatus).toBe("confirmed");
  });

  it("support-window state follows the late delivery time", async () => {
    world.rows = [...filler(600), milestone(601, "delivered", { created_at: "2026-11-27T00:00:00Z" })];
    const { result } = await load();
    expect(result.current.projection?.currentStatus).toBe("support_window_active");
    expect(result.current.projection?.supportWindowEndsAt).toBe(new Date(new Date("2026-11-27T00:00:00Z").setDate(27 + 10)).toISOString());
  });

  it("complaint state reflects a resolution that arrives after the 500th row", async () => {
    world.rows = [
      ...filler(520),
      event(521, { event_type: "complaint_opened" as never, metadata: {} }),
      event(560, { event_type: "complaint_resolved" as never, metadata: {} }),
    ];
    const { result } = await load();
    expect(result.current.projection?.complaintState).toBe("resolved");
  });

  it("internal events beyond the cap stay suppressed and never move the customer status", async () => {
    world.rows = [
      ...filler(550),
      event(551, { title: "Finance hold escalation", event_type: "queue_started", metadata: { queueType: "dispatch_queue" } }),
    ];
    const { result } = await load();
    expect(result.current.projection?.suppressedEventCount).toBeGreaterThanOrEqual(1);
    expect(result.current.projection?.currentStatus).toBe("confirmed");
    expect(JSON.stringify(result.current.publicContract)).not.toMatch(/finance|escalation/i);
  });

  it("only this order's events are projected", async () => {
    world.rows = [...filler(3), milestone(10, "delivered", { order_id: OTHER })];
    const { result } = await load();
    expect(result.current.projection?.derivedFromEventCount).toBe(3);
    expect(result.current.projection?.currentStatus).toBe("confirmed");
  });

  it("a failed read publishes an error and no projection (never a stale or partial one)", async () => {
    world.rows = filler(10);
    const hook = await load();
    expect(hook.result.current.projection).not.toBeNull();

    world.serverMaxRows = 3; // forces an incomplete read
    await act(async () => {
      await hook.result.current.loadByOrderId(ORDER);
    });
    expect(hook.result.current.error).toMatch(/incomplete/i);
    expect(hook.result.current.projection).toBeNull();
    expect(hook.result.current.publicContract).toBeNull();
  });

  it("a superseded slow request cannot overwrite the newer result, whether it succeeds or fails", async () => {
    world.rows = [...filler(2), event(10, { order_id: OTHER }), event(11, { order_id: OTHER }), event(12, { order_id: OTHER })];
    let releaseSlow: () => void = () => {};
    const slow = new Promise<void>((resolve) => { releaseSlow = resolve; }); // one gate shared by every page of the slow read
    world.gate = (orderId) => (orderId === ORDER ? slow : undefined);

    const hook = renderHook(() => useCustomerTimelinePreview());
    let first: Promise<void> = Promise.resolve();
    await act(async () => {
      first = hook.result.current.loadByOrderId(ORDER); // slow, will be superseded
      await hook.result.current.loadByOrderId(OTHER); // newer and fast
    });
    expect(hook.result.current.projection?.derivedFromEventCount).toBe(3);

    world.serverMaxRows = 1; // the stale request will now fail its completeness check
    await act(async () => {
      releaseSlow();
      await first;
    });
    expect(hook.result.current.error).toBeNull(); // the superseded failure is discarded
    expect(hook.result.current.projection?.derivedFromEventCount).toBe(3);
    expect(hook.result.current.loading).toBe(false);
  });

  it("clearing the order id supersedes an in-flight read and stops the spinner", async () => {
    world.rows = filler(3);
    let release: () => void = () => {};
    const slow = new Promise<void>((resolve) => { release = resolve; });
    world.gate = () => slow;
    const hook = renderHook(() => useCustomerTimelinePreview());
    let pending: Promise<void> = Promise.resolve();
    await act(async () => {
      pending = hook.result.current.loadByOrderId(ORDER);
      await hook.result.current.loadByOrderId("  ");
    });
    expect(hook.result.current.loading).toBe(false);
    await act(async () => {
      release();
      await pending;
    });
    expect(hook.result.current.projection).toBeNull();
    expect(hook.result.current.error).toBe("Enter an order ID");
  });

  describe("cancellation (not only publication guards)", () => {
    const many = (orderId: string, n: number, offset = 0) =>
      Array.from({ length: n }, (_, i) => event(offset + i, { order_id: orderId }));

    it("starting a new read cancels the superseded read: no further page is requested for it, even if its stalled page returns", async () => {
      world.rows = [...many(ORDER, 1500), ...many(OTHER, 3, 5000)];
      let releaseSlow: () => void = () => {};
      const slow = new Promise<void>((resolve) => { releaseSlow = resolve; });
      world.gate = (orderId) => (orderId === ORDER ? slow : undefined);

      const hook = renderHook(() => useCustomerTimelinePreview());
      let first: Promise<void> = Promise.resolve();
      await act(async () => {
        first = hook.result.current.loadByOrderId(ORDER);
        await hook.result.current.loadByOrderId(OTHER);
      });
      expect(world.signals[0]?.aborted).toBe(true); // the superseded read was told to stop
      const firstReadRequests = world.requestOrders.filter((o) => o === ORDER).length;
      expect(firstReadRequests).toBe(1); // page 1 only

      await act(async () => {
        releaseSlow(); // the stalled transport "ignores" cancellation and returns successfully
        await first;
      });
      expect(world.requestOrders.filter((o) => o === ORDER).length).toBe(1); // pages 2.. never started
      expect(hook.result.current.projection?.derivedFromEventCount).toBe(3);
    });

    it("unmount cancels the in-flight read and no further page is requested", async () => {
      world.rows = many(ORDER, 1500);
      let release: () => void = () => {};
      const slow = new Promise<void>((resolve) => { release = resolve; });
      world.gate = () => slow;
      const hook = renderHook(() => useCustomerTimelinePreview());
      let pending: Promise<void> = Promise.resolve();
      await act(async () => {
        pending = hook.result.current.loadByOrderId(ORDER);
      });
      hook.unmount();
      expect(world.signals[0]?.aborted).toBe(true);
      release();
      await pending;
      expect(world.requests.length).toBe(1);
    });

    it("loadAllOrderEvents stops before the next page when its signal is aborted between pages", async () => {
      world.rows = many(ORDER, 1500);
      const controller = new AbortController();
      world.onRequest = (n) => {
        if (n === 1) controller.abort(); // aborted while page 1 is in flight
      };
      await expect(loadAllOrderEvents(db, ORDER, controller.signal)).rejects.toThrow(/cancelled/);
      expect(world.requests.length).toBe(1);
    });
  });
});

it("shows no status for an order with no recorded events", async () => {
  const { result } = renderHook(() => useCustomerTimelinePreview());
  await act(async () => { await result.current.loadByOrderId(OTHER); });
  expect(result.current.projection).toBeNull();
  expect(result.current.publicContract).toBeNull();
  expect(result.current.error).toMatch(/no recorded events/i);
});
