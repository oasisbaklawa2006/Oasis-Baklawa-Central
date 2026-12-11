import { describe, expect, it, vi } from "vitest";
import type { CoreRpcClient } from "../coreRpc";
import { describeTriageRecallFailure, TRIAGE_SNOOZE_MS, listMyTriageSnoozes, recallTriageItem, snoozeTriageItem } from "../triageSnoozeContract";

const ITEM = "33333333-3333-4333-8333-333333333333";
const NOW = Date.parse("2026-12-09T10:00:00.000Z");

function client(result: { data?: unknown; error?: { code?: string; message?: string } | null }) {
  return { rpc: vi.fn().mockResolvedValue({ data: result.data ?? null, error: result.error ?? null }) } as unknown as CoreRpcClient & { rpc: ReturnType<typeof vi.fn> };
}

describe("triage snooze contract (Core #680)", () => {
  it("never requests a window beyond Core's 24 hour cap", () => {
    expect(TRIAGE_SNOOZE_MS).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
  });

  it("snoozes with p_item_id and an ISO p_until inside the cap", async () => {
    const c = client({});
    expect(await snoozeTriageItem(c, ITEM, NOW)).toEqual({ ok: true });
    const [name, args] = c.rpc.mock.calls[0];
    expect(name).toBe("snooze_ops_triage_item_v1");
    expect(args.p_item_id).toBe(ITEM);
    const until = Date.parse(args.p_until as string);
    expect(until).toBeGreaterThan(NOW);
    expect(until - NOW).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
  });

  it("maps Core's TRIAGE_FORBIDDEN (hard stop / not owner / resolved) to forbidden, and window errors", async () => {
    expect(await snoozeTriageItem(client({ error: { code: "42501", message: "TRIAGE_FORBIDDEN" } }), ITEM, NOW)).toEqual({ ok: false, failure: "forbidden" });
    expect(await snoozeTriageItem(client({ error: { code: "22023", message: "SNOOZE_WINDOW_INVALID" } }), ITEM, NOW)).toEqual({ ok: false, failure: "window" });
  });

  it("is unavailable, not a success, when the RPC is not deployed", async () => {
    expect(await snoozeTriageItem(client({ error: { code: "PGRST202", message: "Could not find the function" } }), ITEM, NOW)).toEqual({ ok: false, failure: "unavailable" });
  });

  it("refuses a non-uuid item id without calling Core (items not registered in Core stay session-only)", async () => {
    const c = client({});
    expect(await snoozeTriageItem(c, "order:123", NOW)).toEqual({ ok: false, failure: "forbidden" });
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("does not assert state after an unconfirmed recall", () => {
    expect(describeTriageRecallFailure("unknown")).toMatch(/could not be confirmed/i);
    expect(describeTriageRecallFailure("unknown")).not.toMatch(/remains snoozed/i);
  });

  it("recalls for the caller (p_actor_id null)", async () => {
    const c = client({});
    expect(await recallTriageItem(c, ITEM)).toEqual({ ok: true });
    expect(c.rpc).toHaveBeenCalledWith("recall_ops_triage_item_v1", { p_item_id: ITEM, p_actor_id: null });
  });

  it("lists only unexpired snoozes with valid ids (survives re-login: it is read from Core, not memory)", async () => {
    const c = client({
      data: [
        { item_id: ITEM, snoozed_until: "2026-12-09T14:00:00.000Z" },
        { item_id: "44444444-4444-4444-8444-444444444444", snoozed_until: "2026-12-09T09:00:00.000Z" },
        { item_id: "bad", snoozed_until: "2026-12-09T14:00:00.000Z" },
      ],
    });
    const result = await listMyTriageSnoozes(c, NOW);
    expect(result.ok).toBe(true);
    if (result.ok) expect([...result.snoozedUntilByItemId.keys()]).toEqual([ITEM]);
  });

  it("reports unavailable when the list RPC is missing and unknown on a malformed payload", async () => {
    expect(await listMyTriageSnoozes(client({ error: { code: "42883", message: "function does not exist" } }), NOW)).toEqual({ ok: false, failure: "unavailable" });
    expect(await listMyTriageSnoozes(client({ data: { nope: true } }), NOW)).toEqual({ ok: false, failure: "unknown" });
  });
});
