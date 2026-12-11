import { formatDistanceToNowStrict } from "date-fns";
import { Link } from "react-router-dom";
import { AlertOctagon, Clock, UserCheck } from "lucide-react";
import type { AttentionItem } from "@/lib/appverse/attentionStrip";
import { cn } from "@/lib/utils";

interface AttentionStripCardProps {
  item: AttentionItem;
  /** Only present for Waiting on Others rendering -- shows owner + wait age. */
  variant?: "needs-you-now" | "waiting-on-others" | "deferred";
  onSkip?: (id: string) => void;
  onRestore?: (id: string) => void;
  canSkip?: boolean;
  /** Overrides the default "Skip for this session" label (e.g. when the snooze is saved to the account). */
  skipLabel?: string;
}

function urgencyLabel(item: AttentionItem): { label: string; tone: "error" | "warning" | "ready" } | null {
  if (item.hardStop) return { label: "Hard stop", tone: "error" };
  if (item.slaBreached) return { label: "SLA breached", tone: "error" };
  if (item.dueAt && new Date(item.dueAt).getTime() <= Date.now()) return { label: "Overdue", tone: "warning" };
  if (item.newlyAssigned) return { label: "New", tone: "ready" };
  return null;
}

const TONE_CLASSES: Record<"error" | "warning" | "ready", string> = {
  error: "bg-[var(--ops-error-bg)] text-[var(--ops-error-ink)]",
  warning: "bg-[var(--ops-warning-bg)] text-[var(--ops-warning-ink)]",
  ready: "bg-[var(--ops-ready-bg)] text-[var(--ops-ready-ink)]",
};

/**
 * A single attention-strip card (H01-H04, K01). Shows the record, the
 * reason it needs attention, who is accountable, the age/due time, and one
 * primary action -- never more than one, per the design pack.
 */
export default function AttentionStripCard({
  item,
  variant = "needs-you-now",
  onSkip,
  onRestore,
  canSkip = false,
  skipLabel = "Skip for this session",
}: AttentionStripCardProps) {
  const urgency = urgencyLabel(item);
  const dueOrAge = item.dueAt
    ? `Due ${formatDistanceToNowStrict(new Date(item.dueAt), { addSuffix: true })}`
    : `Opened ${formatDistanceToNowStrict(new Date(item.openedAt), { addSuffix: true })}`;

  return (
    <article
      className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 text-left"
      data-testid={`attention-card-${item.id}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{item.recordLabel}</p>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{item.reason}</p>
        </div>
        {urgency && (
          <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide", TONE_CLASSES[urgency.tone])}>
            {urgency.label}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="tabular-nums">{dueOrAge}</span>
        </span>
        {variant === "waiting-on-others" && item.waitingOn ? (
          <span className="inline-flex items-center gap-1">
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{item.waitingOn.ownerLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              waiting {formatDistanceToNowStrict(new Date(item.waitingOn.sinceIso))}
            </span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1">
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {item.accountableOwnerLabel}
          </span>
        )}
      </div>

      <div className="mt-1 flex items-center justify-between gap-3">
        {item.primaryAction ? (
          <Link
            to={item.primaryAction.to}
            className="inline-flex min-h-9 items-center rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90"
          >
            {item.primaryAction.label}
          </Link>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
            Escalation unavailable
          </span>
        )}

        {variant === "deferred" ? (
          onRestore && (
            <button
              type="button"
              onClick={() => {
                onRestore(item.id);
              }}
              className="text-xs font-semibold text-muted-foreground underline-offset-2 hover:underline"
            >
              Bring back
            </button>
          )
        ) : (
          canSkip &&
          onSkip && (
            <button
              type="button"
              onClick={() => {
                onSkip(item.id);
              }}
              className="text-xs font-semibold text-muted-foreground underline-offset-2 hover:underline"
            >
              {skipLabel}
            </button>
          )
        )}
      </div>
    </article>
  );
}
