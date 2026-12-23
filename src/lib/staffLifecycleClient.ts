import { supabase } from "@/integrations/supabase/client";

type RpcError = { code?: string; message: string };
type StaffRpcClient = {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: RpcError | null }>;
};

export type StaffRoleResult = {
  role: string;
  isSalesExecutive: boolean;
  commissionRate: number | null;
};

const FRIENDLY_ERRORS: Record<string, string> = {
  STAFF_ADMIN_REQUIRED: "Only an active admin can manage staff.",
  CANNOT_DEACTIVATE_SELF: "You cannot archive your own account.",
  CANNOT_CHANGE_OWN_ROLE: "You cannot change your own role.",
  SUPER_ADMIN_REQUIRED_FOR_PRIVILEGED_TARGET: "Only a super admin can archive an admin.",
  SUPER_ADMIN_REQUIRED_FOR_PRIVILEGED_ROLE: "Only a super admin can grant or change an admin role.",
  USER_AND_REASON_REQUIRED: "A reason is required.",
  TARGET_IS_NOT_STAFF: "This account is not a staff account.",
  TARGET_IS_DEACTIVATED: "This employee is already deactivated.",
  ROLE_NOT_PROVISIONABLE: "This role cannot be assigned to staff.",
  COMMISSION_RATE_OUT_OF_RANGE: "Commission must be between 0 and 100.",
  USER_NOT_FOUND: "This employee no longer exists.",
};

/** PostgREST reports an RPC that the backend release does not have yet as PGRST202. */
const RPC_NOT_FOUND = "PGRST202";

async function callStaffRpc(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await (supabase as unknown as StaffRpcClient).rpc(name, args);
  if (error?.code === RPC_NOT_FOUND) {
    throw new Error("This action is not available until the Core staff release is live. Nothing was changed.");
  }
  if (error) throw new Error(FRIENDLY_ERRORS[error.message] ?? error.message);
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error("Core did not confirm the staff change.");
  }
  return data as Record<string, unknown>;
}

/** Permanently removes an employee's access. Core updates every staff record in one transaction. */
export async function deactivateStaff(userId: string, reason: string): Promise<void> {
  const result = await callStaffRpc("deactivate_staff_v1", { p_user_id: userId, p_reason: reason });
  if (result.user_id !== userId || result.status !== "deactivated") {
    throw new Error("Core did not confirm that the employee was archived.");
  }
}

/** Suspends an employee's access without archiving the record. */
export async function revokeStaffAccess(userId: string, reason: string): Promise<void> {
  const result = await callStaffRpc("revoke_staff_user", { p_target_user_id: userId, p_reason: reason });
  if (result.id !== userId || result.is_active !== false) {
    throw new Error("Core did not confirm that access was revoked.");
  }
}

/** Sets role, and optionally the sales flag and commission. Omitted fields keep their stored value. */
export async function setStaffRole(
  userId: string,
  role: string,
  options: { isSalesExecutive?: boolean; commissionRate?: number } = {},
): Promise<StaffRoleResult> {
  const result = await callStaffRpc("set_staff_role_v1", {
    p_user_id: userId,
    p_role: role,
    p_is_sales_executive: options.isSalesExecutive ?? null,
    p_commission_rate: options.commissionRate ?? null,
  });
  if (result.user_id !== userId || typeof result.role !== "string" || result.role.toLowerCase() !== role.trim().toLowerCase()) {
    throw new Error("Core did not confirm the role change.");
  }
  return {
    role: result.role,
    isSalesExecutive: result.is_sales_executive === true,
    commissionRate: result.commission_rate == null ? null : Number(result.commission_rate),
  };
}
