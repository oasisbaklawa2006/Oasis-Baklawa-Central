# Realtime fallback controller: consumer census and regression boundary

**Status: census and proposal only. `src/lib/realtime/**` and `useScopedRealtimeSubscription` are NOT modified.**
Evidence: Central `main` (controller `src/lib/realtime/realtimeSubscriptionController.ts`, hook `src/hooks/useScopedRealtimeSubscription.ts`).

## 1. How the shared path actually runs today
- `isRealtimeEnabled` is the constant `false` (`src/hooks/useRealtime.ts`). Therefore **every** consumer of `useScopedRealtimeSubscription` runs the controller with `pollingOnly: true` and never opens a realtime channel. The fallback poller below is the only live-refresh transport.
- Flow: `start()` -> `reconcile()` -> `runSnapshot()` (status `snapshot_loading`, `await snapshot()`, on error status `degraded`, on success `unavailable` in polling-only mode) -> `syncPollingFallback()` starts `setInterval(pollingFallbackMs)` when the status is degraded/unavailable and `pollingFallbackMs > 0`.
- Each tick runs `void snapshot().catch(() => {})`.

## 2. Verified hazards in the fallback ticker (from code reading; not yet reproduced against a consumer)
1. **No in-flight guard.** A snapshot that is slow (or never settles) is not joined; every 30 s another one starts. Consumers' snapshots are page-level fetches, so a hung request multiplies.
2. **Errors are swallowed after the first snapshot.** A failing tick leaves the status `unavailable` (the polling-only steady state): the consumer gets no signal that data has gone stale. Only the very first snapshot can move the status to `degraded`.
3. **No deadline or cancellation** per tick.
4. **No ordering at controller level.** Overlapping ticks rely on each consumer's own stale-answer protection (most have none).

## 3. All consumers (every one passes `pollingFallbackMs: 30_000`)
| # | Consumer | Use | Own stale/ordering protection | Notes |
|---|---|---|---|---|
| 1 | `components/WhatsAppInbox.tsx` | WhatsApp inbox refresh | not assessed | **EXCLUDED workstream (WhatsApp protected release)** |
| 2 | `components/warroom/RawIntelligenceTab.tsx` | War Room raw intelligence | not assessed | also reads `isRealtimeEnabled` directly |
| 3 | `hooks/useAdminRealtimeToasts.ts` (2 subscriptions) | admin toasts | not assessed | toast side effects: a duplicate/late snapshot could repeat notifications |
| 4 | `hooks/useApplicationBadge.ts` | app badge count | not assessed | |
| 5 | `hooks/useStableSubscription.ts` | generic wrapper (`enabled && isRealtimeEnabled`) | n/a | its own callers must be censused before any change |
| 6 | `pages/admin/AdminDashboard.tsx` | dashboard aggregates | not assessed | |
| 7 | `pages/admin/AdminPricing.tsx` | pricing | not assessed | |
| 8 | `pages/admin/CMDWarRoom.tsx` (3 subscriptions) | War Room | not assessed | three independent tickers in one page |
| 9 | `pages/admin/CentralOrderPool.tsx` | order pool | not assessed | |
| 10 | `pages/admin/OrderManagement.tsx` | order management | not assessed | |
`src/lib/realtime/census.ts` is a separate documentation-only list (Point23) and does not drive behaviour.

## 4. Regression boundary for any controller change
`src/lib/realtime/__tests__/realtimeStandards.test.ts` must keep passing unchanged (snapshot-before-delta, deltas ignored while the first snapshot is in flight, degraded polling after snapshot failure, status transitions, dedupe, scope guard). New behaviour must be additive: no change to existing status transitions, scope/channel authorisation or dedupe rules.

## 5. Proposed minimal change (NOT implemented)
Inside `syncPollingFallback` only: (a) skip a tick while the previous tick's snapshot is pending; (b) bound each tick with a deadline (e.g. 20 s) and treat expiry/rejection as a failed tick; (c) after N consecutive failed ticks surface `degraded` through the existing `onStatusChange`; (d) restore `unavailable` on the next success. Tests: guard, deadline, consecutive-failure status, recovery, `stop()` during a tick, and the unchanged standards suite.

## 6. Why it was not edited in this pass
It is shared infrastructure behind 10 live consumers (plus an excluded WhatsApp surface). Change (c) is visible to every consumer's `onStatusChange` handler and I have not read each handler to confirm none treats `degraded` as a hard error. Prerequisite: complete the "own protection" column (rows 2-10). Changes (a) and (b) alone are invisible to consumers and could be done first.

## 7. Rollback
Docs only; a future controller change would be a single-file revert.
