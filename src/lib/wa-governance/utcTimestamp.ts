/**
 * `whatsapp_messages` and `whatsapp_message_packets` store UTC in columns without a time zone, so the
 * API returns them with no offset and a browser would read them as local time (5:30 out in India).
 * Adds the missing `Z`; values that already carry an offset are returned unchanged.
 */
export function utcIso<T extends string | null | undefined>(value: T): T {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value)) return value;
  if (/(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(value)) return value;
  return `${value.replace(" ", "T")}Z` as T;
}
