import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isRealtimeEnabled } from "@/hooks/useRealtime";
import {
  assertAuthorizedRealtimeChannel,
  createRealtimeSubscriptionController,
  normalizeRealtimeChannelName,
  toRealtimeDeltaPayload,
  type PostgresChangeSpec,
  type RealtimeDeltaMode,
  type RealtimeDomain,
  type RealtimeScope,
  type RealtimeDeltaPayload,
  type RealtimeTransportStatus,
} from "@/lib/realtime";
import { removeDuplicateRealtimeChannel } from "@/utils/realtime";

export type ScopedRealtimeSubscriptionOptions = {
  domain: RealtimeDomain;
  scope: RealtimeScope;
  changes: PostgresChangeSpec[];
  enabled?: boolean;
  mode?: RealtimeDeltaMode;
  snapshot: (signal?: AbortSignal) => Promise<void>;
  onDelta?: () => void;
  onAcceptedDelta?: (payload: RealtimeDeltaPayload) => void;
  onStatusChange?: (status: RealtimeTransportStatus) => void;
  pollingFallbackMs?: number;
};

/**
 * Point23 canonical Central subscription: snapshot first, scoped delta second.
 * Realtime is never business truth — default mode refetches via snapshot on accepted deltas.
 */
export function useScopedRealtimeSubscription(options: ScopedRealtimeSubscriptionOptions) {
  const {
    domain,
    scope,
    changes,
    enabled = true,
    mode = "refetch",
    snapshot,
    onDelta,
    onAcceptedDelta,
    onStatusChange,
    pollingFallbackMs,
  } = options;

  const scopeKey = JSON.stringify(scope);
  const changesKey = JSON.stringify(changes);
  const scopeRef = useRef(scope);
  const changesRef = useRef(changes);
  const snapshotRef = useRef(snapshot);
  const onDeltaRef = useRef(onDelta);
  const onAcceptedDeltaRef = useRef(onAcceptedDelta);
  const onStatusChangeRef = useRef(onStatusChange);

  useEffect(() => {
    scopeRef.current = scope;
    changesRef.current = changes;
    snapshotRef.current = snapshot;
    onDeltaRef.current = onDelta;
    onAcceptedDeltaRef.current = onAcceptedDelta;
    onStatusChangeRef.current = onStatusChange;
  }, [scope, changes, snapshot, onDelta, onAcceptedDelta, onStatusChange]);

  useEffect(() => {
    if (!enabled) return;

    const currentScope = scopeRef.current;
    const currentChanges = changesRef.current;
    const auth = assertAuthorizedRealtimeChannel(domain, currentScope);
    if (auth.allowed !== true) {
      console.warn("[useScopedRealtimeSubscription] unauthorized channel:", auth.reason);
      return;
    }

    if (!isRealtimeEnabled) {
      const controller = createRealtimeSubscriptionController({
        domain,
        scope: currentScope,
        changes: currentChanges,
        mode,
        snapshot: (signal) => snapshotRef.current(signal),
        onStatusChange: (status) => onStatusChangeRef.current?.(status),
        pollingFallbackMs,
        pollingOnly: true,
        channelAdapter: {
          subscribe: () => {
            throw new Error("useScopedRealtimeSubscription polling-only path must not subscribe");
          },
        },
      });

      void controller.start();

      return () => {
        controller.stop();
      };
    }

    const channelName = normalizeRealtimeChannelName(auth.channelName);
    removeDuplicateRealtimeChannel(channelName);

    const controller = createRealtimeSubscriptionController({
      domain,
      scope: currentScope,
      changes: currentChanges,
      mode,
      snapshot: (signal) => snapshotRef.current(signal),
      onDelta: (payload) => {
        if (mode === "refetch") {
          void snapshotRef.current();
        }
        onDeltaRef.current?.();
        onAcceptedDeltaRef.current?.(payload);
      },
      onStatusChange: (status) => onStatusChangeRef.current?.(status),
      pollingFallbackMs,
      channelAdapter: {
        subscribe: (name, onStatus, onChange) => {
          let channel = supabase.channel(name);
          for (const spec of currentChanges) {
            channel = channel.on(
              "postgres_changes",
              {
                event: spec.event,
                schema: spec.schema,
                table: spec.table,
                ...(spec.filter ? { filter: spec.filter } : {}),
              },
              (payload) => {
                const preferred = payload.eventType === "DELETE" ? payload.old : payload.new;
                const fallback = payload.eventType === "DELETE" ? payload.new : payload.old;
                const candidate =
                  preferred && Object.keys(preferred).length > 0 ? preferred : fallback;
                const row = (candidate && Object.keys(candidate).length > 0
                  ? candidate
                  : {}) as Record<string, unknown>;
                onChange({
                  ...toRealtimeDeltaPayload(spec.table, row),
                  changeEvent: payload.eventType,
                  raw: row,
                });
              },
            );
          }

          channel.subscribe((status) => {
            if (status === "SUBSCRIBED") onStatus("SUBSCRIBED");
            else if (status === "CHANNEL_ERROR") onStatus("CHANNEL_ERROR");
            else if (status === "TIMED_OUT") onStatus("TIMED_OUT");
            else if (status === "CLOSED") onStatus("CLOSED");
          });

          return {
            unsubscribe: () => {
              void supabase.removeChannel(channel);
            },
          };
        },
      },
    });

    void controller.start();

    return () => {
      controller.stop();
    };
  }, [domain, scopeKey, changesKey, enabled, mode, pollingFallbackMs]);
}
