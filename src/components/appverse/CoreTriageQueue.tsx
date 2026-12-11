import type { MyTriageItemsController } from "@/hooks/useMyTriageItems";
import { describeTriageItemsFailure } from "@/lib/core-contracts/opsTriageItemsContract";

interface Props {
  triage: MyTriageItemsController;
  /** Actor-scoped server snoozes (Core #680), keyed by triage item id. Never applied to hard stops. */
  snoozedUntilByItemId?: ReadonlyMap<string, string>;
}

const EMPTY_SNOOZES: ReadonlyMap<string, string> = new Map();

function formatUntil(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toLocaleString() : iso;
}

/**
 * WA-01: the caller's own unresolved Core triage items (list_my_ops_triage_items_v1).
 * Core supplies only an opaque source key and a hard-stop flag. This panel shows exactly that: it does not infer a
 * domain, severity, title or age, and an empty queue is never presented as proof that every domain is clear.
 */
export default function CoreTriageQueue({ triage, snoozedUntilByItemId = EMPTY_SNOOZES }: Props) {
  const { status, items, truncated, stale } = triage;
  const hardStops = items.filter((item) => item.hardStop).length;

  return (
    <section
      className="rounded-2xl border border-border/80 bg-background p-4"
      aria-labelledby="core-triage-queue-heading"
      data-testid="core-triage-queue"
    >
      <h2 id="core-triage-queue-heading" className="text-sm font-semibold">
        Core triage queue
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">Unresolved items assigned to you by Core producers.</p>

      {status === "loading" && (
        <p role="status" className="mt-3 text-xs text-muted-foreground" data-testid="core-triage-loading">
          Loading Core triage items…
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
              No unresolved Core triage items are assigned to you. This does not prove that other operational domains are
              clear.
            </p>
          ) : (
            <>
              <p className="mt-3 text-xs font-medium" data-testid="core-triage-summary">
                {items.length}{truncated ? "+" : ""} unresolved · {hardStops} hard stop{hardStops === 1 ? "" : "s"}
              </p>
              <ul className="mt-2 space-y-2">
                {items.map((item) => {
                  const snoozedUntil = item.hardStop ? undefined : snoozedUntilByItemId.get(item.itemId);
                  return (
                    <li
                      key={item.itemId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 px-3 py-2 text-xs"
                      data-testid="core-triage-item"
                      data-hard-stop={item.hardStop ? "true" : "false"}
                    >
                      <span className="break-all">
                        <span className="text-muted-foreground">Source </span>
                        <span className="font-medium">{item.sourceKey}</span>
                      </span>
                      {item.hardStop ? (
                        <span className="font-semibold text-destructive" data-testid="core-triage-hard-stop">
                          Hard stop · cannot be snoozed
                        </span>
                      ) : snoozedUntil ? (
                        <span className="text-muted-foreground" data-testid="core-triage-snoozed">
                          Snoozed until {formatUntil(snoozedUntil)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">Open</span>
                      )}
                    </li>
                  );
                })}
              </ul>
              {truncated && (
                <p className="mt-2 text-xs text-muted-foreground" data-testid="core-triage-truncated">
                  Showing the first {items.length} items; more exist.
                </p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
