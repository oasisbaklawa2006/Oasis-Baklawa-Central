import { rgsGovernedRpc } from "@/lib/rgsGovernedRpc";

export interface CoverResult {
  reservation: Record<string, unknown> | null;
  error: string | null;
}

/** PostgREST and Postgres both have a code for "no such function"; Central can be live before the Core release. */
const isMissingFunction = (error: { message: string; code?: string }) =>
  error.code === "PGRST202" || error.code === "42883" || /could not find the function/i.test(error.message);

/**
 * Reserves the still-missing part of a Ready Goods reservation from stock that is available now.
 *
 * Core returns an existing reservation unchanged when it is asked to reserve the same order line again, so stock made
 * for an order after it was reserved needs this separate step.
 */
export async function coverReservationFromStock(reservationId: string): Promise<CoverResult> {
  const { data, error } = await rgsGovernedRpc.rpc("cover_rgs_reservation_from_stock_v1", {
    p_reservation_id: reservationId,
    p_correlation_id: crypto.randomUUID(),
  });
  if (error) return { reservation: null, error: isMissingFunction(error) ? null : error.message || "Could not reserve the new stock" };
  return { reservation: data, error: null };
}
