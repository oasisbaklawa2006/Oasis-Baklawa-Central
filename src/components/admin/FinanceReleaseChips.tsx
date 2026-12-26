import type { FinanceReleaseState } from "@/utils/financeReleaseState";

type ChipTone = "default" | "success" | "warn" | "destructive" | "muted";

function toneClass(tone: ChipTone): string {
  switch (tone) {
    case "success":
      return "border-emerald-300 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100";
    case "warn":
      return "border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100";
    case "destructive":
      return "border-red-300 bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-100";
    case "muted":
      return "border-border bg-muted/50 text-muted-foreground";
    default:
      return "border-border bg-card text-foreground";
  }
}

interface FinanceReleaseChipsProps {
  state: FinanceReleaseState;
  /** Show human labels instead of compact lowercase */
  variant?: "admin" | "compact";
  className?: string;
}

/**
 * Read-only chips for Phase 2C finance visibility. Parent computes `deriveFinanceReleaseState`.
 */
export function FinanceReleaseChips({ state, variant = "admin", className = "" }: FinanceReleaseChipsProps) {
  const labels =
    variant === "admin"
      ? {
          awaiting: "Awaiting Advance",
          advanceOk: "Advance Verified",
          balance: "Balance Pending",
          hold: "Finance Hold",
          released: "Finance Released",
        }
      : {
          awaiting: "awaiting advance",
          advanceOk: "advance verified",
          balance: "balance pending",
          hold: "finance hold",
          released: "finance released",
        };

  // Only what is true right now: listing every state, active or not, made an
  // unpaid order read as "Advance verified" and "Finance released" at once.
  const chips = [
    { on: state.awaiting_advance, label: labels.awaiting, tone: "warn", title: "The advance is not received or not verified yet" },
    { on: state.advance_verified, label: labels.advanceOk, tone: "success", title: "The required advance is covered" },
    { on: state.balance_pending, label: labels.balance, tone: "warn", title: "The order is not fully paid" },
    { on: state.finance_hold, label: labels.hold, tone: "destructive", title: "Finance is holding this order" },
    { on: state.finance_released, label: labels.released, tone: "success", title: "Finance has no block on this order" },
  ] as const satisfies ReadonlyArray<{ on: boolean; label: string; tone: ChipTone; title: string }>;

  return (
    <div className={`flex flex-wrap gap-1 ${className}`}>
      {chips.filter((chip) => chip.on).map((chip) => (
        <span
          key={chip.label}
          title={chip.title}
          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${toneClass(chip.tone)}`}
        >
          {chip.label}
        </span>
      ))}
    </div>
  );
}
