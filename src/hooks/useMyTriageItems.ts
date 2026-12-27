import { useCallback, useEffect, useRef, useState } from "react";
import { defaultCoreRpcClient, type CoreRpcClient } from "@/lib/core-contracts/coreRpc";
import { listMyTriageItems, orderTriageItems, type CoreTriageItem } from "@/lib/core-contracts/opsTriageItemsContract";

const REFRESH_MS = 60_000;

export type MyTriageItemsStatus = "loading" | "ready" | "unavailable" | "forbidden" | "read_error";

export interface MyTriageItemsController {
  status: MyTriageItemsStatus;
  /** The caller's own unresolved Core triage items, hard stops first. Empty never means "all clear". */
  items: readonly CoreTriageItem[];
  /** True when more items exist than the bounded read returned. */
  truncated: boolean;
  /** True when `items` is the last confirmed list shown during a transient read error. */
  stale: boolean;
  /** Reads the list again now. */
  reload: () => Promise<void>;
}

/**
 * Loads WA-01's actor-scoped triage items (list_my_ops_triage_items_v1) and keeps them fresh on an interval and on focus.
 * `ownerId` is the signed-in actor; Core scopes the read to them and any row for anyone else fails the read closed.
 * Authority denial or a missing function clears the list (never retain another scope's data); a transient error keeps the
 * last confirmed list but marks it stale. Read-only: this hook never writes.
 */
export function useMyTriageItems(
  ownerId: string | null,
  client: CoreRpcClient = defaultCoreRpcClient(),
  enabled = true,
): MyTriageItemsController {
  const [status, setStatus] = useState<MyTriageItemsStatus>("loading");
  const [items, setItems] = useState<readonly CoreTriageItem[]>([]);
  const [truncated, setTruncated] = useState(false);
  // The owner whose read produced the stored state. Anything stored for a different owner is never returned.
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const alive = useRef(true);
  const requestSeq = useRef(0);
  const active = enabled && ownerId !== null;

  const reload = useCallback(async () => {
    const seq = ++requestSeq.current;
    const result = await listMyTriageItems(client, ownerId);
    // Only the newest read may update state: an older, slower response must not overwrite a newer one.
    if (!alive.current || seq !== requestSeq.current) return;
    setLoadedFor(ownerId);
    if (result.ok === false) {
      if (result.failure === "unavailable" || result.failure === "forbidden") {
        setItems([]);
        setTruncated(false);
        setStatus(result.failure);
      } else {
        setStatus("read_error");
      }
      return;
    }
    setItems(orderTriageItems(result.items));
    setTruncated(result.truncated);
    setStatus("ready");
  }, [client, ownerId]);

  useEffect(() => {
    // A new actor or client must never inherit the previous actor's list.
    requestSeq.current += 1;
    alive.current = active;
    setItems([]);
    setTruncated(false);
    setLoadedFor(null);
    setStatus("loading");
    if (!active) {
      return () => {
        alive.current = false;
      };
    }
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
  }, [active, reload]);

  // On the render where the owner changed in place, the effect has not yet cleared the previous actor's state.
  if (loadedFor !== ownerId) return { status: "loading", items: [], truncated: false, stale: false, reload };
  return { status, items, truncated, stale: status === "read_error" && items.length > 0, reload };
}
