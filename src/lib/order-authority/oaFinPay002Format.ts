/** Exact rupee text to paise without floating point. Returns null for anything but up to two decimals. */
export function rupeesToMinor(input: string): number | null {
  const text = input.trim();
  // Commas are accepted only as valid Indian (1,10,000) or western (110,000) grouping, never as free separators.
  if (text.includes(",") && !/^(?:\d{1,2}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) return null;
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(text.replace(/,/g, ""));
  if (!m) return null;
  const minorUnits = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(minorUnits) ? minorUnits : null;
}
export const inr = (minorUnits: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minorUnits / 100);
