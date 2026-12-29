import { factoryDay } from "@/lib/packingFloor/packingFloor";

/** Dispatch date of a job as the floor reads it. Days are factory (India) calendar days. */
export interface Due { days: number; today: boolean; late: boolean; label: string }

const factoryDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });
const DAY_MS = 86_400_000;

export function dueOf(date: string | null | undefined, now: number): Due | null {
  if (!date) return null;
  // A plain date is already a factory day; a timestamp is read in factory time.
  if (Number.isNaN(Date.parse(date))) return null;
  const day = date.length === 10 ? date : factoryDate.format(new Date(date));
  const days = Math.round((Date.parse(day) - Date.parse(factoryDate.format(now))) / DAY_MS);
  const label = days < 0 ? `Overdue ${-days}d` : days === 0 ? "Due today" : `Due ${factoryDay(`${day}T12:00:00+05:30`)}`;
  return { days, today: days === 0, late: days < 0, label };
}
