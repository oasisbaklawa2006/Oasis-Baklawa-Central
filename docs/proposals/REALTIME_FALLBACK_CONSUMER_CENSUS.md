# Realtime fallback controller: consumer census and regression boundary

**Status: census and proposal only. `src/lib/realtime/**` and `useScopedRealtimeSubscription` are NOT modified.**
Evidence: Central `main` `2e7a6970ccd01cdd12ae6cd680f78cf20d7f3e65` (controller `src/lib/realtime/realtimeSubscriptionController.ts`, hook `src/hooks/useScopedRealtimeSubscription.ts`).

## 1. How the shared path actually runs today
- `isRealtimeEnabled` is the constant `false` (`src/hooks/useRealtime.ts`). Therefore enabled consumers of `useScopedRealtimeSubscription` run the controller with `pollingOnly: true` and never open a realtime channel through this hook. The generic wrapper explicitly disables itself with the flag off; consumers that never start have no poller. However, a pending initial snapshot that rejects after cleanup calls `stop()` can set `degraded` and recreate the interval before `reconcile()` observes the stopped state. Other independent refresh paths are outside this census.
- Flow: `start()` -> `reconcile()` -> `runSnapshot()` (status `snapshot_loading`, `await snapshot()`, on error status `degraded`, on success `unavailable` in polling-only mode) -> `syncPollingFallback()` starts `setInterval(pollingFallbackMs)` when the status is degraded/unavailable and `pollingFallbackMs > 0`.
- Each tick runs `void snapshot().catch(() => {})`.

## 2. Verified hazards in the fallback ticker (from code reading; not yet reproduced against a consumer)
1. **No in-flight guard.** A snapshot that is slow (or never settles) is not joined; every 30 s another one starts. Consumers' snapshots are page-level fetches, so a hung request multiplies.
2. **Rejected tick promises are swallowed; synchronous throws escape.** The current `void snapshot().catch(...)` only catches a returned promise rejection, not a synchronous throw before the promise is returned. After a successful initial snapshot, polling-only status is `unavailable`; a failing tick does not change it. If the initial snapshot rejects, status becomes `degraded` and even successful polling ticks leave it `degraded` until a later reconcile changes it. Polling ticks do not signal freshness through status.
3. **No deadline or cancellation** per tick.
4. **Late initial rejection after stop.** The `runSnapshot` catch updates status and syncs polling before the stopped check in `reconcile`; an interval may be recreated after cleanup. Future runtime work must prevent this lifecycle leak.
5. **No ordering at controller level.** Overlapping ticks rely on each consumer's own stale-answer protection (most have none).

## 3. Consumer census (explicit intervals and inherited defaults)
All listed subscription call sites pass `pollingFallbackMs: 30_000` explicitly except the two `useAdminRealtimeToasts` calls, which omit it and inherit the controller's 30-second default. The generic wrapper is disabled while the global flag is false.
| # | Consumer | Use | Own stale/ordering protection | Notes |
|---|---|---|---|---|
| 1 | `components/WhatsAppInbox.tsx` | WhatsApp inbox refresh | not assessed | **EXCLUDED workstream (WhatsApp protected release)** |
| 2 | `components/warroom/RawIntelligenceTab.tsx` | War Room raw intelligence | not assessed | also reads `isRealtimeEnabled` directly |
| 3 | `hooks/useAdminRealtimeToasts.ts` (2 subscriptions) | admin toasts | not assessed | both snapshots are no-ops; toasts are emitted by `onAcceptedDelta`, which cannot execute through the polling-only controller. Duplicate/late polling snapshots cannot repeat these notifications. |
| 4 | `hooks/useApplicationBadge.ts` | app badge count | not assessed | `fetchCount` resolves normally on a Supabase response error; see error contract below. |
| 5 | `hooks/useStableSubscription.ts` | generic wrapper (`enabled && isRealtimeEnabled`) | n/a | inactive with current flag; no controller or ticker starts. Its callers must be censused before enabling it. |
| 6 | `pages/admin/AdminDashboard.tsx` | dashboard aggregates | not assessed | |
| 7 | `pages/admin/AdminPricing.tsx` | pricing | not assessed | |
| 8 | `pages/admin/CMDWarRoom.tsx` (3 subscriptions) | War Room | not assessed | three independent tickers in one page |
| 9 | `pages/admin/CentralOrderPool.tsx` | order pool | not assessed | |
| 10 | `pages/admin/OrderManagement.tsx` | order management | not assessed | |
`src/lib/realtime/census.ts` is a separate documentation-only list (Point23) and does not drive behaviour.

## 4. Regression boundary for any controller change
`src/lib/realtime/__tests__/realtimeStandards.test.ts` must keep passing unchanged (snapshot-before-delta, deltas ignored while the first snapshot is in flight, degraded polling after snapshot failure, status transitions, dedupe, scope guard). New behaviour must be additive: no change to existing status transitions, scope/channel authorisation or dedupe rules.

## 5. Proposed minimal change (NOT implemented)
Proposed only: (a) skip a tick while the previous tick's snapshot is pending; (b) define a deadline and cooperative transport cancellation, retaining ownership until settlement rather than merely abandoning accounting; (c) after N consecutive failed ticks surface `degraded` through the existing `onStatusChange`; (d) restore `unavailable` on the next success. Changes (c)/(d) require a separately agreed consumer error contract: consumers must propagate unsuccessful fetches instead of resolving normally (e.g. `useApplicationBadge.fetchCount` currently ignores Supabase response errors). Rejection/expiry alone cannot detect swallowed fetch errors or certify freshness. Tests: guard, deadline, actual transport cancellation, non-cooperative request handling, consecutive-failure status, recovery, `stop()` during a tick, late initial rejection after `stop()` (no restarted interval or status publication), and unchanged standards suite.

## 6. Why it was not edited in this pass
The table contains 10 consumer-site rows, including WhatsApp and the inactive wrapper. Excluding the disabled wrapper leaves nine potentially enabled sites (12 subscription call sites, including two toast no-ops and three CMDWarRoom subscriptions); the number of mounted active controllers is not measured. WhatsApp remains an excluded protected workstream. Change (c) is visible to consumer `onStatusChange` handlers; their error/ordering contracts must be assessed before rollout. The separate #717 implementation is not part of this documentation PR; cancellation changes require consumer-specific regression validation and must not be described as universally invisible.

## 7. Rollback
Docs only; revert this document independently. Any future runtime rollback must cover the actual changed controller, hook and consumer files.
