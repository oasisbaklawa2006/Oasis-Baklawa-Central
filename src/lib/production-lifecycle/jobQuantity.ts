/**
 * What a production job's numbers mean.
 *
 * A job raised from a customer order carries its quantity in kilograms, while Ready Goods, packing and the order itself
 * count sealed packs. The pack weight that Core used is frozen on the reservation behind the job, so every screen reads
 * it from there. Jobs without that record (older ones) keep their plain number, because their unit is not known.
 */
export interface JobQuantitySource {
  assigned_qty: number | null;
  reservation?: { order_conversion_v1?: unknown } | null;
}

/** PostgREST select fragment that supplies `reservation`. */
export const JOB_RESERVATION_SELECT = "reservation:inventory_reservations(order_conversion_v1)";

/** Net weight in kg of one sealed pack, or null when the job has no confirmed conversion. */
export function jobPackWeightKg(job: JobQuantitySource): number | null {
  const conversion = job.reservation?.order_conversion_v1;
  if (!conversion || typeof conversion !== "object") return null;
  const record = conversion as Record<string, unknown>;
  if (record.conversion_status !== "CONFIRMED") return null;
  const weight = Number(record.primary_pack_net_weight_kg);
  return Number.isFinite(weight) && weight > 0 ? weight : null;
}

/** Kilograms are stored to the gram; this removes floating point dust such as 0.30000000000000004. */
export const toGramPrecision = (kg: number): number => Math.round(kg * 1000) / 1000;

const plain = (value: number): string => String(toGramPrecision(value));

/** "12 packs (6 kg)" for an order job, or the plain number when the unit is not known. */
export function formatJobQuantity(job: JobQuantitySource, quantity: number | null | undefined = job.assigned_qty): string {
  const value = Number(quantity ?? 0);
  const pack = jobPackWeightKg(job);
  if (pack === null) return plain(value);
  const packs = toGramPrecision(value / pack);
  return `${plain(packs)} ${packs === 1 ? "pack" : "packs"} (${plain(value)} kg)`;
}
