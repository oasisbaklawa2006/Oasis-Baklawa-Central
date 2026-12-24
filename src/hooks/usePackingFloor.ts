import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { withTvTimeout } from "@/lib/tvDevice";
import {
  boardNotReleased, FloorFormatError, floorErrorMessage, hasUnacceptedOrder, parseBoard, soundsBetween, type FloorBoard,
} from "@/lib/packingFloor/packingFloor";
import { FloorBuzzer } from "@/lib/packingFloor/sounds";

type RpcReply = { data: unknown; error: { message?: string; code?: string } | null };
/** Core functions from migration 20261224200000, not yet in the generated types. */
const core = supabase as unknown as { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<RpcReply> };

export const FLOOR_POLL_MS = 10_000;
const REMIND_MS = 30_000;
const READ_FAILED = "Could not load the packing board.";

export type FloorAction =
  | "accept" | "set_order" | "set_item" | "send_bom" | "store_reply" | "collect" | "made" | "correct_made" | "send"
  | "use_extra" | "assign_table" | "take_charge" | "add_order" | "correct_extra" | "set_settings";
export interface FloorCommand { action: FloorAction; orderId?: string; itemId?: string; args?: Record<string, unknown> }

export function usePackingFloor() {
  const [board, setBoard] = useState<FloorBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notReleased, setNotReleased] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [soundOn, setSoundOn] = useState(false);
  const [buzzer] = useState(() => new FloorBuzzer());
  const latest = useRef(0);
  const last = useRef<{ board: FloorBoard; now: number } | null>(null);
  const skew = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    try {
      const { data, error: failure } = await withTvTimeout(() => core.rpc("packing_floor_board_v1"));
      if (request !== latest.current) return;
      if (failure) {
        setError(floorErrorMessage(failure, READ_FAILED));
        setNotReleased(boardNotReleased(failure));
        return;
      }
      const next = parseBoard(data);
      // A TV clock is often wrong, so every countdown runs on the database clock.
      const at = Date.parse(next.server_now);
      skew.current = at - Date.now();
      const sounds = soundsBetween(last.current?.board ?? null, next, at, last.current?.now ?? at);
      if (sounds.length) buzzer.play(sounds[0]);
      last.current = { board: next, now: at };
      setBoard(next);
      setNow(at);
      setUpdatedAt(Date.now());
      setError(null);
      setNotReleased(false);
    } catch (reason) {
      if (request !== latest.current) return;
      setError(reason instanceof FloorFormatError ? reason.message : READ_FAILED);
      setNotReleased(false);
    }
  }, [buzzer]);

  useEffect(() => {
    void refresh();
    const poll = window.setInterval(() => void refresh(), FLOOR_POLL_MS);
    const tick = window.setInterval(() => { setNow(Date.now() + skew.current); }, 1_000);
    // The buzzer repeats until somebody accepts the new order.
    const remind = window.setInterval(() => {
      if (last.current && hasUnacceptedOrder(last.current.board)) buzzer.play("order");
    }, REMIND_MS);
    return () => {
      latest.current += 1;
      window.clearInterval(poll);
      window.clearInterval(tick);
      window.clearInterval(remind);
    };
  }, [refresh, buzzer]);

  useEffect(() => () => { buzzer.close(); }, [buzzer]);

  const toggleSound = useCallback(async (on: boolean) => {
    if (!on) {
      buzzer.close();
      setSoundOn(false);
      return false;
    }
    const started = await buzzer.enable();
    setSoundOn(started);
    return started;
  }, [buzzer]);

  /** One retry with the same key after a lost answer, so a flaky phone cannot count work twice. */
  const run = useCallback(async (command: FloorCommand): Promise<{ ok: true; extra: number } | { ok: false; message: string }> => {
    const payload = {
      p_action: command.action, p_idempotency_key: crypto.randomUUID(),
      p_order_id: command.orderId ?? null, p_order_item_id: command.itemId ?? null, p_args: command.args ?? {},
    };
    let reply: RpcReply | null = null;
    for (let attempt = 0; attempt < 2 && !reply; attempt += 1) {
      try {
        const answer = await withTvTimeout(() => core.rpc("packing_floor_command_v1", payload));
        // An error without a database code is a lost connection, not a refusal.
        if (!answer.error || answer.error.code) reply = answer;
      } catch {
        // Tried again with the same key.
      }
    }
    await refresh();
    // It may have been saved without us hearing back, so never invite a blind second save.
    if (!reply) return { ok: false, message: "No answer from the server. Check the slip before you save again." };
    if (reply.error) return { ok: false, message: floorErrorMessage(reply.error) };
    return { ok: true, extra: Number((reply.data as { extra_quantity?: number } | null)?.extra_quantity ?? 0) };
  }, [refresh]);

  return { board, error, notReleased, updatedAt, now, soundOn, toggleSound, play: buzzer.play.bind(buzzer), refresh, run };
}
