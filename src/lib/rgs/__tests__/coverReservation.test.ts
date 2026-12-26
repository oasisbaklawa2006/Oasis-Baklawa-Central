import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rgsGovernedRpc", () => ({ rgsGovernedRpc: { rpc } }));

import { coverReservationFromStock } from "../coverReservation";

beforeEach(() => { rpc.mockReset(); });

describe("coverReservationFromStock", () => {
  it("returns the reservation Core updated", async () => {
    rpc.mockResolvedValue({ data: { id: "r1", reserved_qty: 12 }, error: null });
    await expect(coverReservationFromStock("r1")).resolves.toEqual({ reservation: { id: "r1", reserved_qty: 12 }, error: null });
    expect(rpc).toHaveBeenCalledWith("cover_rgs_reservation_from_stock_v1", expect.objectContaining({ p_reservation_id: "r1" }));
  });

  it("is quiet when the Core release is not live yet, but reports a real refusal", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    await expect(coverReservationFromStock("r1")).resolves.toEqual({ reservation: null, error: null });
    rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "NOT_AUTHORIZED" } });
    await expect(coverReservationFromStock("r1")).resolves.toEqual({ reservation: null, error: "NOT_AUTHORIZED" });
  });
});
