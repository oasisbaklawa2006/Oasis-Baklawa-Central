import { beforeEach, describe, expect, it, vi } from "vitest";
import { deactivateStaff, revokeStaffAccess, setStaffRole } from "@/lib/staffLifecycleClient";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

beforeEach(() => rpc.mockReset());

describe("staff lifecycle client", () => {
  it("archives only when Core confirms the same employee", async () => {
    rpc.mockResolvedValueOnce({ data: { user_id: "u1", status: "deactivated" }, error: null });
    await expect(deactivateStaff("u1", "Left")).resolves.toBeUndefined();
    expect(rpc).toHaveBeenCalledWith("deactivate_staff_v1", { p_user_id: "u1", p_reason: "Left" });

    for (const data of [null, [], {}, { user_id: "u2", status: "deactivated" }, { user_id: "u1", status: "active" }]) {
      rpc.mockResolvedValueOnce({ data, error: null });
      await expect(deactivateStaff("u1", "Left")).rejects.toThrow("Core did not confirm");
    }
  });

  it("says nothing changed when the Core function is not released yet", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    await expect(deactivateStaff("u1", "Left")).rejects.toThrow("Nothing was changed");
    await expect(setStaffRole("u1", "admin")).rejects.toThrow("Nothing was changed");
  });

  it("translates known Core errors and passes others through", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "CANNOT_CHANGE_OWN_ROLE" } });
    await expect(setStaffRole("u1", "admin")).rejects.toThrow("You cannot change your own role.");
    rpc.mockResolvedValueOnce({ data: null, error: { message: "connection lost" } });
    await expect(setStaffRole("u1", "admin")).rejects.toThrow("connection lost");
  });

  it("revokes only when the returned record is inactive", async () => {
    rpc.mockResolvedValueOnce({ data: { id: "u1", is_active: false }, error: null });
    await expect(revokeStaffAccess("u1", "Leave")).resolves.toBeUndefined();
    rpc.mockResolvedValueOnce({ data: { id: "u1", is_active: true }, error: null });
    await expect(revokeStaffAccess("u1", "Leave")).rejects.toThrow("did not confirm");
  });

  it("returns the values Core stored and rejects a different role", async () => {
    const stored = { user_id: "u1", role: "sales_executive", is_sales_executive: true, commission_rate: "2.5" };
    rpc.mockResolvedValueOnce({ data: stored, error: null });
    await expect(setStaffRole("u1", "SALES_EXECUTIVE", { commissionRate: 2.5 })).resolves.toEqual({
      role: "sales_executive", isSalesExecutive: true, commissionRate: 2.5,
    });
    expect(rpc).toHaveBeenCalledWith("set_staff_role_v1", {
      p_user_id: "u1", p_role: "SALES_EXECUTIVE", p_is_sales_executive: null, p_commission_rate: 2.5,
    });
    rpc.mockResolvedValueOnce({ data: stored, error: null });
    await expect(setStaffRole("u1", "admin")).rejects.toThrow("did not confirm");
  });
});
