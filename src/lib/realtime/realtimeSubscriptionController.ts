import {
  createRealtimeDedupeState,
  evaluateRealtimeDelta,
  recordAcceptedRealtimeDelta,
  type RealtimeDedupeState,
} from "./realtimeDedupe";
import { assertAuthorizedRealtimeChannel } from "./realtimeScopeGuard";
import {
  canApplyRealtimeDelta,
  nextStatusAfterChannelFailure,
  nextStatusAfterSnapshot,
  nextStatusAfterSubscribeSuccess,
  shouldRunPollingFallback,
} from "./realtimeTransportState";
import type {
  RealtimeDeltaPayload,
  RealtimeSubscriptionConfig,
  RealtimeTransportStatus,
} from "./types";

export type RealtimeChannelStatus = "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED";

export type RealtimeChannelAdapter = {
  subscribe: (
    channelName: string,
    onStatus: (status: RealtimeChannelStatus) => void,
    onChange: (payload: RealtimeDeltaPayload) => void,
  ) => { unsubscribe: () => void };
};

export type RealtimeSubscriptionController = {
  start: () => Promise<void>;
  stop: () => void;
  getStatus: () => RealtimeTransportStatus;
  getChannelName: () => string | null;
  handleDelta: (payload: RealtimeDeltaPayload) => void;
  reconcile: () => Promise<void>;
  isPollingFallbackActive: () => boolean;
};

type ControllerOptions = RealtimeSubscriptionConfig & {
  channelAdapter: RealtimeChannelAdapter;
  now?: () => number;
  /** Snapshot + periodic polling only — no realtime channel (global kill switch). */
  pollingOnly?: boolean;
};

export function createRealtimeSubscriptionController(
  options: ControllerOptions,
): RealtimeSubscriptionController {
  const {
    domain,
    scope,
    snapshot,
    onDelta,
    onStatusChange,
    channelAdapter,
    maxReconnectAttempts = 5,
    reconnectBackoffMs = 10_000,
    pollingFallbackMs = 30_000,
    now = () => Date.now(),
    pollingOnly = false,
  } = options;

  const auth = assertAuthorizedRealtimeChannel(domain, scope);
  if (auth.allowed !== true) {
    throw new Error(auth.reason);
  }

  const channelName = auth.channelName;
  let status: RealtimeTransportStatus = "idle";
  let dedupe: RealtimeDedupeState = createRealtimeDedupeState();
  let channelUnsubscribe: (() => void) | null = null;
  let reconnectAttempts = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let pollingTimer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;
  let snapshotCompleted = false;
  let generation = 0;

  const setStatus = (next: RealtimeTransportStatus) => {
    if (status === next) return;
    status = next;
    onStatusChange?.(next);
    syncPollingFallback();
  };

  const clearTimers = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pollingTimer) {
      clearInterval(pollingTimer);
      pollingTimer = null;
    }
    releasePendingTick();
  };

  /**
   * Cancel the transport when a tick times out. Permit one identity-tracked recovery
   * attempt, but cap outstanding non-cooperative requests to avoid an unbounded backlog.
   * The abort signal is cooperative and does not change transport status.
   */
  let pendingTick: { abort: AbortController } | null = null;
  let pendingTickTimer: ReturnType<typeof setTimeout> | null = null;
  const abandonedTicks = new Set<{ abort: AbortController }>();

  const releasePendingTick = (tick?: { abort: AbortController }) => {
    if (tick !== undefined) {
      abandonedTicks.delete(tick);
      if (tick !== pendingTick) {
        // Once an older transport settles, an already-aborted active tick
        // may become the sole outstanding transport. Permit one recovery.
        if (pendingTick?.abort.signal.aborted && abandonedTicks.size === 0) {
          abandonedTicks.add(pendingTick);
          pendingTick = null;
          if (pendingTickTimer) clearTimeout(pendingTickTimer);
          pendingTickTimer = null;
        }
        return;
      }
    }
    if (tick === undefined && pendingTick) {
      pendingTick.abort.abort();
      abandonedTicks.add(pendingTick);
    }
    pendingTick = null;
    if (pendingTickTimer) {
      clearTimeout(pendingTickTimer);
      pendingTickTimer = null;
    }
  };

  const runPollingTick = () => {
    if (stopped || pendingTick !== null || abandonedTicks.size > 1) return;
    const tick = { abort: new AbortController() };
    pendingTick = tick;
    pendingTickTimer = setTimeout(() => {
      if (pendingTick !== tick) return;
      tick.abort.abort();
      // Allow one recovery attempt if a legacy callback ignores cancellation.
      // Never keep abandoning requests: a second hung transport retains the slot.
      if (abandonedTicks.size === 0) {
        abandonedTicks.add(tick);
        pendingTick = null;
        pendingTickTimer = null;
      }
    }, Math.max(60_000, pollingFallbackMs * 2));
    let result: Promise<void>;
    try {
      result = snapshot(tick.abort.signal);
    } catch {
      releasePendingTick(tick);
      return;
    }
    void result.then(
      () => releasePendingTick(tick),
      () => releasePendingTick(tick),
    );
  };

  const syncPollingFallback = () => {
    const shouldPoll = !stopped && shouldRunPollingFallback(status, pollingFallbackMs);
    if (shouldPoll && !pollingTimer) {
      pollingTimer = setInterval(runPollingTick, pollingFallbackMs);
    } else if (!shouldPoll && pollingTimer) {
      clearInterval(pollingTimer);
      pollingTimer = null;
      releasePendingTick();
    }
  };

  const runSnapshot = async (snapshotGeneration: number): Promise<boolean> => {
    setStatus("snapshot_loading");
    snapshotCompleted = false;
    try {
      await snapshot();
    } catch {
      if (stopped || snapshotGeneration !== generation) return false;
      setStatus("degraded");
      return false;
    }
    if (stopped || snapshotGeneration !== generation) return false;
    snapshotCompleted = true;
    setStatus(nextStatusAfterSnapshot(status));
    return true;
  };

  const connectChannel = () => {
    if (stopped) return;
    setStatus("connecting");
    if (stopped) return;

    channelUnsubscribe?.();
    channelUnsubscribe = null;

    let subscription: { unsubscribe: () => void } | null = null;
    try {
      subscription = channelAdapter.subscribe(
        channelName,
        (channelStatus) => {
          if (stopped) return;

          if (channelStatus === "SUBSCRIBED") {
            reconnectAttempts = 0;
            setStatus(nextStatusAfterSubscribeSuccess());
            return;
          }

          if (
            channelStatus === "CHANNEL_ERROR" ||
            channelStatus === "TIMED_OUT" ||
            channelStatus === "CLOSED"
          ) {
            reconnectAttempts += 1;
            channelUnsubscribe?.();
            channelUnsubscribe = null;
            setStatus(nextStatusAfterChannelFailure(reconnectAttempts, maxReconnectAttempts));

            if (!stopped && reconnectAttempts < maxReconnectAttempts) {
              reconnectTimer = setTimeout(() => {
                void reconcile();
              }, reconnectBackoffMs);
            }
          }
        },
        (payload) => {
          handleDelta(payload);
        },
      );
    } catch (error) {
      subscription?.unsubscribe();
      throw error;
    }

    if (stopped || status === "degraded" || status === "unavailable") {
      subscription.unsubscribe();
      return;
    }
    channelUnsubscribe = subscription.unsubscribe;
  };

  const reconcile = async () => {
    if (stopped) return;
    const currentGen = ++generation;
    dedupe = createRealtimeDedupeState();
    const snapshotOk = await runSnapshot(currentGen);
    if (stopped || currentGen !== generation) return;
    if (pollingOnly) {
      if (snapshotOk) {
        setStatus("unavailable");
      }
      return;
    }
    if (snapshotOk) {
      connectChannel();
    }
  };

  const handleDelta = (payload: RealtimeDeltaPayload) => {
    if (!snapshotCompleted) {
      return;
    }
    if (!canApplyRealtimeDelta(status)) {
      return;
    }

    const decision = evaluateRealtimeDelta(dedupe, payload);
    if (!decision.accept) {
      return;
    }

    recordAcceptedRealtimeDelta(dedupe, payload);
    onDelta?.(payload);
  };

  const start = async () => {
    if (stopped) {
      stopped = false;
    }
    await reconcile();
  };

  const stop = () => {
    stopped = true;
    generation += 1;
    clearTimers();
    channelUnsubscribe?.();
    channelUnsubscribe = null;
    snapshotCompleted = false;
    reconnectAttempts = 0;
    dedupe = createRealtimeDedupeState();
    setStatus("idle");
  };

  return {
    start,
    stop,
    getStatus: () => status,
    getChannelName: () => channelName,
    handleDelta,
    reconcile,
    isPollingFallbackActive: () => pollingTimer != null,
  };
}

/** Map postgres payload to versioned delta — realtime is never authoritative business truth. */
export function toRealtimeDeltaPayload(
  table: string,
  raw: Record<string, unknown>,
  now: () => number = () => Date.now(),
): RealtimeDeltaPayload {
  const entityId =
    (typeof raw.id === "string" && raw.id) ||
    (typeof raw.order_id === "string" && raw.order_id) ||
    undefined;

  const updatedAt =
    (typeof raw.updated_at === "string" && Date.parse(raw.updated_at)) ||
    (typeof raw.created_at === "string" && Date.parse(raw.created_at)) ||
    now();

  return {
    eventId: `${table}:${entityId ?? "row"}:${updatedAt}:${JSON.stringify(raw)}`,
    version: Number.isFinite(updatedAt) ? updatedAt : now(),
    table,
    entityId,
    occurredAt: new Date(updatedAt).toISOString(),
    raw,
  };
}
