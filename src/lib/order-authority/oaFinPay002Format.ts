/** Exact rupee text to paise without floating point. Returns null for anything but up to two decimals. */
export function rupeesToMinor(input: string): number | null {
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(input.trim().replace(/,/g, ""));
  if (!m) return null;
  const minorUnits = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(minorUnits) ? minorUnits : null;
}
export const inr = (minorUnits: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minorUnits / 100);
