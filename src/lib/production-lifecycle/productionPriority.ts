const DAY_MS = 86_400_000;

/**
 * Urgent only when the order must leave today, tomorrow or is already late. An order without a dispatch date is normal:
 * marking everything urgent keeps every factory wall red and hides the work that really is.
 */
export function productionPriority(dispatchDate: string | null | undefined, now = Date.now()): "normal" | "urgent" {
  if (!dispatchDate) return "normal";
  // A plain date means that day in India; the factory has the whole day.
  const due = Date.parse(dispatchDate.length === 10 ? `${dispatchDate}T23:59:59+05:30` : dispatchDate);
  return Number.isFinite(due) && due - now < 2 * DAY_MS ? "urgent" : "normal";
}
