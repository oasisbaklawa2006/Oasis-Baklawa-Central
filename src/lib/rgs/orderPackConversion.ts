export type RgsConversion = {
  conversion_status: string;
  commercial_quantity: number | null;
  commercial_uom: string | null;
  primary_pack_count: number | null;
  manufacturing_quantity_kg: number | null;
  rounding_variance_kg: number | null;
};

type ConfirmedConversion = RgsConversion & {
  conversion_status: "CONFIRMED";
  primary_pack_count: number;
};

export function parseRgsConversion(value: unknown): RgsConversion {
  const unavailable: RgsConversion = {
    conversion_status: "UNAVAILABLE", commercial_quantity: null, commercial_uom: null,
    primary_pack_count: null, manufacturing_quantity_kg: null, rounding_variance_kg: null,
  };
  if (!value || typeof value !== "object") return unavailable;
  const v = value as Record<string, unknown>;
  const numberOrNull = (n: unknown) => typeof n === "number" && Number.isFinite(n) ? n : null;
  const result: RgsConversion = {
    conversion_status: typeof v.conversion_status === "string" ? v.conversion_status : "UNAVAILABLE",
    commercial_quantity: numberOrNull(v.commercial_quantity),
    commercial_uom: typeof v.commercial_uom === "string" ? v.commercial_uom : null,
    primary_pack_count: numberOrNull(v.primary_pack_count),
    manufacturing_quantity_kg: numberOrNull(v.manufacturing_quantity_kg),
    rounding_variance_kg: numberOrNull(v.rounding_variance_kg),
  };
  if (result.conversion_status === "CONFIRMED" &&
    (result.commercial_quantity == null || !result.commercial_uom ||
      result.primary_pack_count == null || !Number.isInteger(result.primary_pack_count) || result.primary_pack_count <= 0 ||
      result.manufacturing_quantity_kg == null || result.rounding_variance_kg == null)) return unavailable;
  return result;
}
