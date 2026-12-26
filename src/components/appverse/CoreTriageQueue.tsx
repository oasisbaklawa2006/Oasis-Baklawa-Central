import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { MyTriageItemsController } from "@/hooks/useMyTriageItems";
import { describeTriageItemsFailure } from "@/lib/core-contracts/opsTriageItemsContract";
import { describeTriageSource } from "@/lib/core-contracts/opsTriageProducerContract";

interface Props {
  triage: MyTriageItemsController;
  /** Actor-scoped server snoozes (Core #680), keyed by triage item id. Never applied to hard stops. */
  snoozedUntilByItemId?: ReadonlyMap<string, string>;
  /** Order numbers and customer names, keyed by source key. */
  names?: ReadonlyMap<string, string>;
}

const EMPTY_SNOOZES: ReadonlyMap<string, string> = new Map();

const MAX_TIMER_MS = 2_147_483_647;

/** A snooze counts only while its expiry is in the future at `now`; an unparseable time is not an active snooze. */
function activeSnooze(iso: string | undefined, now: number): string | undefined {
  if (!iso) return undefined;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > now ? iso : undefined;
}

function nextSnoozeExpiry(
  items: MyTriageItemsController["items"],
  snoozes: ReadonlyMap<string, string>,
  now: number,
): number | null {
  let next: number | null = null;
  for (const item of items) {
    if (item.hardStop) continue;
    const iso = activeSnooze(snoozes.get(item.itemId), now);
    if (iso === undefined) continue;
    const ms = Date.parse(iso);
    if (next === null || ms < next) next = ms;
  }
  return next;
}

function formatUntil(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toLocaleString() : iso;
}

/**
 * WA-01: the caller's own unresolved Core triage items (list_my_ops_triage_items_v1).
 * Core supplies a source key and a hard-stop flag. A key of a kind Core documents is named and linked to where that work
 * is handled; any other key is shown as given. This panel does not infer a severity, title or age, and an empty queue is never presented as proof that every domain is clear.
 */
export default function CoreTriageQueue({ triage, snoozedUntilByItemId = EMPTY_SNOOZES, names = EMPTY_SNOOZES }: Props) {
  const { status, items, truncated, stale } = triage;
  // Snooze expiry is judged against the clock at render time, and a timer re-renders at the next expiry, so an expired
  // snooze never lingers until the next read. Hard stops are never snoozed.
  const [now, setNow] = useState(() => Date.now());
  const nextExpiry = nextSnoozeExpiry(items, snoozedUntilByItemId, now);
  useEffect(() => {
    if (nextExpiry === null) return undefined;
    const delay = Math.min(Math.max(nextExpiry - Date.now(), 0) + 50, MAX_TIMER_MS);
    const timer = window.setTimeout(() => {
      setNow(Date.now());
    }, delay);
    return () => {
      window.clearTimeout(timer);
    };
  }, [nextExpiry]);
  const hardStops = items.filter((item) => item.hardStop).length;

  return (
    <section
      className="rounded-2xl border border-border/80 bg-background p-4"
      aria-labelledby="core-triage-queue-heading"
      data-testid="core-triage-queue"
    >
      <h2 id="core-triage-queue-heading" className="text-sm font-semibold">
        Late or urgent work for you
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">Orders, messages, tickets and deliveries that are late or need help, and are yours.</p>

      {status === "loading" && (
        <p role="status" className="mt-3 text-xs text-muted-foreground" data-testid="core-triage-loading">
          Loading…
        </p>
      )}

      {(status === "unavailable" || status === "forbidden") && (
        <p role="status" className="mt-3 text-xs text-muted-foreground" data-testid="core-triage-unavailable">
          {describeTriageItemsFailure(status)}
        </p>
      )}

      {status === "read_error" && (
        <p role="alert" className="mt-3 text-xs text-destructive" data-testid="core-triage-error">
          {describeTriageItemsFailure("unknown")}
          {stale ? " Showing the last confirmed list below." : ""}
        </p>
      )}

      {(status === "ready" || stale) && (
        <>
          {items.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground" data-testid="core-triage-empty">
              Nothing late or urgent is assigned to you. Work without an owner is not shown here.
            </p>
          ) : (
            <>
              <p className="mt-3 text-xs font-medium" data-testid="core-triage-summary">
                {items.length}{truncated ? "+" : ""} to do · {hardStops} urgent
              </p>
              <ul className="mt-2 space-y-2">
                {items.map((item) => {
                  const snoozedUntil = item.hardStop ? undefined : activeSnooze(snoozedUntilByItemId.get(item.itemId), now);
                  const source = describeTriageSource(item.sourceKey);
                  return (
                    <li
                      key={item.itemId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 px-3 py-2 text-xs"
                      data-testid="core-triage-item"
                      data-hard-stop={item.hardStop ? "true" : "false"}
                    >
                      <span className="break-all">
                        {source ? (
                          <Link to={source.to} className="font-medium underline-offset-2 hover:underline">
                            {source.label} {names.get(item.sourceKey) ?? source.reference}
                          </Link>
                        ) : (
                          <>
                            <span className="text-muted-foreground">Source </span>
                            <span className="font-medium">{item.sourceKey}</span>
                          </>
                        )}
                      </span>
                      {item.hardStop ? (
                        <span className="font-semibold text-destructive" data-testid="core-triage-hard-stop">
                          Urgent
                        </span>
                      ) : snoozedUntil ? (
                        <span className="text-muted-foreground" data-testid="core-triage-snoozed">
                          Snoozed until {formatUntil(snoozedUntil)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">To do</span>
                      )}
                    </li>
                  );
                })}
              </ul>
              {truncated && (
                <p className="mt-2 text-xs text-muted-foreground" data-testid="core-triage-truncated">
                  Showing the first {items.length} items; more may exist.
                </p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
