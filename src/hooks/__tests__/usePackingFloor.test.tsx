import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import { usePackingFloor } from "../usePackingFloor";

const board = {
  server_now: "2026-12-24T04:30:00Z", emergency_minutes: 30, in_charge: null,
  can: { manage: true, floor: true, RGS: true, "3PGS": true }, orders: [], tables: [], extra: [], today: [],
};
let commands: { data: unknown; error: { code?: string; message?: string } | null }[] = [];
const sent = () => rpc.mock.calls.filter(([name]) => name === "packing_floor_command_v1").map(([, args]) => args);

beforeEach(() => {
  commands = [];
  rpc.mockReset();
  rpc.mockImplementation((name: string) => Promise.resolve(name === "packing_floor_board_v1" ? { data: board, error: null } : commands.shift()));
});

describe("usePackingFloor", () => {
  it("runs the countdown on the database clock", async () => {
    const { result } = renderHook(() => usePackingFloor());
    await waitFor(() => expect(result.current.board).not.toBeNull());
    expect(result.current.now).toBe(Date.parse(board.server_now));
  });

  it("repeats a lost save once with the same key, so work is not counted twice", async () => {
    commands = [{ data: null, error: { message: "Failed to fetch" } }, { data: { extra_quantity: 2 }, error: null }];
    const { result } = renderHook(() => usePackingFloor());
    await waitFor(() => expect(result.current.board).not.toBeNull());
    let reply: unknown;
    await act(async () => { reply = await result.current.run({ action: "made", itemId: "i1", args: { quantity: 5 } }); });
    expect(reply).toEqual({ ok: true, extra: 2 });
    expect(sent()).toHaveLength(2);
    expect(sent()[0].p_idempotency_key).toBe(sent()[1].p_idempotency_key);
  });

  it("does not repeat a refusal, and keeps the last board when a reading fails", async () => {
    commands = [{ data: null, error: { code: "42501", message: "PACKING_FLOOR_ROLE_REQUIRED" } }];
    const { result } = renderHook(() => usePackingFloor());
    await waitFor(() => expect(result.current.board).not.toBeNull());
    rpc.mockImplementation((name: string) => Promise.resolve(name === "packing_floor_board_v1" ? { data: null, error: { code: "57014", message: "timeout" } } : commands.shift()));
    let reply: unknown;
    await act(async () => { reply = await result.current.run({ action: "accept", orderId: "o1" }); });
    expect(reply).toEqual({ ok: false, message: "Your role cannot do this." });
    expect(sent()).toHaveLength(1);
    expect(result.current.board).not.toBeNull();
    expect(result.current.error).not.toBeNull();
  });

  it.each([["PGRST202", true], ["57014", false]])("tells a board that is not released from a failed first reading (%s)", async (code, notReleased) => {
    rpc.mockResolvedValue({ data: null, error: { code, message: "failed" } });
    const { result } = renderHook(() => usePackingFloor());
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.notReleased).toBe(notReleased);
    expect(result.current.error).not.toContain("Not saved");
  });
});
