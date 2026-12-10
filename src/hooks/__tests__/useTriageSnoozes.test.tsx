import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CoreRpcClient } from "@/lib/core-contracts/coreRpc";
import { useTriageSnoozes } from "../useTriageSnoozes";

const ITEM = "77777777-7777-4777-8777-777777777777";
const future = () => new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

describe("useTriageSnoozes", () => {
  it("loads persisted snoozes from Core on mount (cross-session / cross-device)", async () => {
    const client = { rpc: vi.fn().mockResolvedValue({ data: [{ item_id: ITEM, snoozed_until: future() }], error: null }) } as unknown as CoreRpcClient;
    const { result } = renderHook(() => useTriageSnoozes(client));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.snoozedUntilByItemId.has(ITEM)).toBe(true);
  });

  it("re-reads after a snooze and after a recall, so Core invalidations show up", async () => {
    let snoozed = false;
    const client = {
      rpc: vi.fn(async (name: string) => {
        if (name === "snooze_ops_triage_item_v1") snoozed = true;
        if (name === "recall_ops_triage_item_v1") snoozed = false;
        if (name === "list_my_ops_triage_snoozes_v1") return { data: snoozed ? [{ item_id: ITEM, snoozed_until: future() }] : [], error: null };
        return { data: null, error: null };
      }),
    } as unknown as CoreRpcClient;
    const { result } = renderHook(() => useTriageSnoozes(client));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    await act(async () => void (await result.current.snooze(ITEM)));
    await waitFor(() => expect(result.current.snoozedUntilByItemId.has(ITEM)).toBe(true));
    await act(async () => void (await result.current.recall(ITEM)));
    await waitFor(() => expect(result.current.snoozedUntilByItemId.has(ITEM)).toBe(false));
  });

  it("reports unavailable when the Core RPCs are not deployed", async () => {
    const client = { rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }) } as unknown as CoreRpcClient;
    const { result } = renderHook(() => useTriageSnoozes(client));
    await waitFor(() => expect(result.current.status).toBe("unavailable"));
    expect(result.current.snoozedUntilByItemId.size).toBe(0);
  });

  it("keeps the last confirmed snooze on background read failure and clears it on a successful empty read", async () => {
    let listResponse: { data: unknown; error: { code: string; message: string } | null } = { data: [{ item_id: ITEM, snoozed_until: future() }], error: null };
    const client = { rpc: vi.fn(async () => listResponse) } as unknown as CoreRpcClient;
    const { result } = renderHook(() => useTriageSnoozes(client));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.snoozedUntilByItemId.has(ITEM)).toBe(true);
    listResponse = { data: null, error: { code: "XX000", message: "temporary read failure" } };
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await waitFor(() => expect(result.current.status).toBe("read_error"));
    expect(result.current.snoozedUntilByItemId.has(ITEM)).toBe(true);
    listResponse = { data: [], error: null };
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.snoozedUntilByItemId.has(ITEM)).toBe(false);
  });

  it("reports a refresh failure separately when the write succeeded but the list re-read fails", async () => {
    let listCalls = 0;
    const client = {
      rpc: vi.fn(async (name: string) => {
        if (name === "list_my_ops_triage_snoozes_v1") {
          listCalls += 1;
          return listCalls === 1 ? { data: [], error: null } : { data: null, error: { code: "XX000", message: "boom" } };
        }
        return { data: null, error: null };
      }),
    } as unknown as CoreRpcClient;
    const { result } = renderHook(() => useTriageSnoozes(client));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    let outcome: Awaited<ReturnType<typeof result.current.snooze>> | undefined;
    await act(async () => {
      outcome = await result.current.snooze(ITEM);
    });
    expect(outcome).toEqual({ ok: false, failure: "refresh" });
    expect(result.current.status).toBe("read_error");
  });
  it("removes only the confirmed recall when the list refresh fails", async () => {
    const other = "88888888-8888-4888-8888-888888888888";
    let reads = 0;
    const client = { rpc: vi.fn(async (name: string) => {
      if (name === "recall_ops_triage_item_v1") return { data: null, error: null };
      reads += 1;
      return reads === 1
        ? { data: [{ item_id: ITEM, snoozed_until: future() }, { item_id: other, snoozed_until: future() }], error: null }
        : { data: null, error: { code: "XX000", message: "read unavailable" } };
    }) } as unknown as CoreRpcClient;
    const { result } = renderHook(() => useTriageSnoozes(client));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    await act(async () => { expect(await result.current.recall(ITEM)).toEqual({ ok: false, failure: "refresh" }); });
    expect(result.current.status).toBe("read_error");
    expect(result.current.snoozedUntilByItemId.has(ITEM)).toBe(false);
    expect(result.current.snoozedUntilByItemId.has(other)).toBe(true);
  });

  it("retains a snooze if the recall outcome is unknown", async () => {
    const client = { rpc: vi.fn(async (name: string) => name === "recall_ops_triage_item_v1"
      ? { data: null, error: { code: "XX000", message: "unknown outcome" } }
      : { data: [{ item_id: ITEM, snoozed_until: future() }], error: null }) } as unknown as CoreRpcClient;
    const { result } = renderHook(() => useTriageSnoozes(client));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    await act(async () => { expect(await result.current.recall(ITEM)).toEqual({ ok: false, failure: "unknown" }); });
    expect(result.current.snoozedUntilByItemId.has(ITEM)).toBe(true);
  });

});
