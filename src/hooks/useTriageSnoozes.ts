import { useCallback, useEffect, useRef, useState } from "react";
import { defaultCoreRpcClient, type CoreRpcClient } from "@/lib/core-contracts/coreRpc";
import {
  listMyTriageSnoozes,
  recallTriageItem,
  snoozeTriageItem,
  type TriageActionResult,
} from "@/lib/core-contracts/triageSnoozeContract";

const REFRESH_MS = 60_000;

export type TriageSnoozeStatus = "loading" | "ready" | "unavailable" | "read_error";

export interface TriageSnoozeController {
  status: TriageSnoozeStatus;
  /** Server-owned, actor-scoped snoozes (Core PR #680): triage item id -> snoozed-until ISO. */
  snoozedUntilByItemId: ReadonlyMap<string, string>;
  snooze: (triageItemId: string) => Promise<TriageActionResult>;
  recall: (triageItemId: string) => Promise<TriageActionResult>;
}

/**
 * Loads the caller's persistent snoozes from Core and keeps them fresh. Core invalidates a snooze when an item's owner,
 * hard-stop flag or resolution changes, so the list is re-read on an interval, on focus, and after every write.
 * If the RPCs are not deployed the controller reports "unavailable" and callers fall back to session-only behaviour.
 */
export function useTriageSnoozes(client: CoreRpcClient = defaultCoreRpcClient(), enabled = true): TriageSnoozeController {
  const [status, setStatus] = useState<TriageSnoozeStatus>("loading");
  const [map, setMap] = useState<ReadonlyMap<string, string>>(() => new Map());
  const alive = useRef(true);
  const requestSeq = useRef(0);

  const reload = useCallback(async (): Promise<boolean> => {
    const seq = ++requestSeq.current;
    const result = await listMyTriageSnoozes(client);
    // Only the newest read may update state: a slow older response must not resurrect a recalled snooze.
    if (!alive.current || seq !== requestSeq.current) return true;
    if (result.ok === false) {
      if (result.failure === "unavailable" || result.failure === "forbidden") {
        // Never retain actor-scoped data after an authority denial.
        setMap(new Map());
      } else {
        // Keep only the last confirmed, unexpired entries during a transient failure.
        // The read_error status explicitly marks these as stale, not a fresh result.
        setMap((previous) => new Map([...previous].filter(([, until]) => Date.parse(until) > Date.now())));
      }
      setStatus(result.failure === "unavailable" ? "unavailable" : "read_error");
      return false;
    }
    setMap(result.snoozedUntilByItemId);
    setStatus("ready");
    return true;
  }, [client]);

  useEffect(() => {
    // New client/enabled scope must not inherit a previous actor's last-known list.
    requestSeq.current += 1;
    alive.current = enabled;
    setMap(new Map());
    setStatus("loading");
    if (!enabled) return () => { alive.current = false; };
    void reload();
    const timer = window.setInterval(() => void reload(), REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive.current = false;
      requestSeq.current += 1;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, reload]);

  const snooze = useCallback(
    async (id: string): Promise<TriageActionResult> => {
      const result = await snoozeTriageItem(client, id);
      if (!result.ok) return result;
      return (await reload()) ? result : { ok: false, failure: "refresh" };
    },
    [client, reload],
  );

  const recall = useCallback(
    async (id: string): Promise<TriageActionResult> => {
      const result = await recallTriageItem(client, id);
      if (!result.ok) return result;
      // Invalidate any older in-flight list read before removing the confirmed recall.
      requestSeq.current += 1;
      setMap(previous => {
        const next = new Map(previous);
        next.delete(id);
        return next;
      });
      return (await reload()) ? result : { ok: false, failure: "refresh" };
    },
    [client, reload],
  );

  return { status, snoozedUntilByItemId: map, snooze, recall };
}
