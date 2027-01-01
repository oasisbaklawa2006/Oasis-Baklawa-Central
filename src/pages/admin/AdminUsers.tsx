import { PhoneCards } from "@/components/admin/PhoneCards";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2, UserPlus, Building2, LockKeyhole, Mail, X, Archive, AlertTriangle, Search, ExternalLink } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/hooks/useAuth";
import type { Database } from "@/integrations/supabase/types";
import { assertStaffInviteResponse, staffInviteFailureMessage } from "@/lib/staff-invite-response";
import { deactivateStaff, revokeStaffAccess, setStaffRole } from "@/lib/staffLifecycleClient";
import { STAFF_ROLE_GROUPS, isAssignableStaffRole, staffRoleKey, staffRoleLabel } from "@/lib/staffRoles";
import { assertMutationPersisted } from "@/lib/supabaseMutationGuard";

/* ─── types ─── */
type UserRow = Database["public"]["Tables"]["users"]["Row"] & {
  /** Soft-delete column when present in DB; may be absent from generated Row */
  deleted_at?: string | null;
};

interface RoleRow {
  id: string;
  role_key: string;
  role_name: string;
  is_active: boolean | null;
}

interface PermissionRow {
  id: string;
  permission_key: string;
  permission_name: string;
  module_name: string;
}

interface RolePermMap {
  id: string;
  role_id: string | null;
  permission_id: string | null;
}

/* ─── Constants ─── */
const MODULES = [
  "Client Governance",
  "Product Catalog",
  "Pricing Matrix",
  "Orders",
  "Production",
  "Assembly",
  "Packing",
  "Dispatch",
  "Finance",
  "Support",
  "Settings",
  "Audit",
];

const DEPARTMENTS = [
  "Assembly",
  "Packaging Store",
  "Bakery",
  "Chocolate",
  "Baklawa",
  "Fusion Sweets",
  "Nuts and Mixes",
  "Dragees",
  "Operations",
  "Ready Goods Store",
];

const INVITE_STATUS_LABELS: Record<string, { label: string; color: string }> = {
  invited: { label: "Invited", color: "bg-amber-100 text-amber-700" },
  active: { label: "Active", color: "bg-green-100 text-green-700" },
  inactive: { label: "Inactive", color: "bg-muted text-muted-foreground" },
  blocked: { label: "Blocked", color: "bg-red-100 text-red-700" },
  revoked: { label: "Revoked", color: "bg-red-100 text-red-700" },
};

const ROLES_REQUIRING_DEPARTMENT = new Set([
  "hod_arabic", "hod_fusion", "hod_chocolate", "hod_bakery",
  "hod_nuts", "hod_assembly", "hod_dragees",
  "store_incharge", "production_manager", "assembly_manager",
  "dispatch_manager", "dispatch_incharge", "packing_supervisor",
  "store_ready_goods", "rgs_admin",
]);

const errorMessage = (error: unknown) => (error as { message?: string } | null)?.message || "Unknown error";

const StaffRoleOptions = () => (
  <>
    {STAFF_ROLE_GROUPS.map(({ group, roles }) => (
      <optgroup key={group} label={group}>
        {roles.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </optgroup>
    ))}
  </>
);

const AdminUsers = () => {
  const { user } = useAuth();
  const [tab, setTab] = useState("employees");
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [allPermissions, setAllPermissions] = useState<PermissionRow[]>([]);
  const [rolePermMap, setRolePermMap] = useState<RolePermMap[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);

  // Employee search + filter
  const [empSearch, setEmpSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [currentUserRole, setCurrentUserRole] = useState<string | null>(null);

  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [rolePermsEditing, setRolePermsEditing] = useState<string[]>([]);
  const [savingRole, setSavingRole] = useState(false);

  const [showCredentialsModal, setShowCredentialsModal] = useState(false);
  const [invitedEmployee, setInvitedEmployee] = useState<{
    email: string;
    role: string;
  } | null>(null);

  const [accessAction, setAccessAction] = useState<{ kind: "archive" | "revoke"; target: UserRow } | null>(null);
  const [accessReason, setAccessReason] = useState("");
  const [savingAccess, setSavingAccess] = useState(false);
  // One save at a time per employee, so an older response cannot replace a newer one.
  const [savingStaffIds, setSavingStaffIds] = useState<ReadonlySet<string>>(new Set());
  const savingStaffRef = useRef(new Set<string>());

  const [nf, setNf] = useState({
    name: "",
    email: "",
    dept: "none",
    designation: "",
    role: "none",
  });

  const fetchData = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      try {
        const [usersRes, rolesRes, permsRes, rpMapRes] = await Promise.all([
          supabase.from("users").select("*").order("created_at", { ascending: false }),
          supabase.from("roles").select("*").order("role_name"),
          supabase.from("permissions").select("*").order("module_name, permission_name"),
          supabase.from("role_permission_map").select("*"),
        ]);

        const allUsers = (usersRes.data ?? []) as UserRow[];
        setUsers(allUsers);

        const me = allUsers.find((u) => u.id === user?.id);
        if (me) setCurrentUserRole(me.role);

        setRoles((rolesRes.data as RoleRow[]) ?? []);
        setAllPermissions((permsRes.data as PermissionRow[]) ?? []);
        setRolePermMap((rpMapRes.data as RolePermMap[]) ?? []);
      } catch (error) {
        console.error("Fetch error", error);
      } finally {
        if (!opts?.silent) setLoading(false);
      }
    },
    [user?.id],
  );

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const permsByModule = (mod: string) => allPermissions.filter((p) => p.module_name === mod);
  const getRolePermIds = (roleId: string) =>
    rolePermMap
      .filter((m) => m.role_id === roleId)
      .map((m) => m.permission_id!)
      .filter(Boolean);

  const handleNewRoleChange = (roleKey: string) => {
    const needsDept = ROLES_REQUIRING_DEPARTMENT.has(roleKey);
    setNf((prev) => ({
      ...prev,
      role: roleKey,
      dept: needsDept ? prev.dept : "none",
    }));
  };

  const filteredUsers = useMemo(() => {
    return users
      .filter((u) => !u.deleted_at)
      .filter((u) => {
        const q = empSearch.toLowerCase();
        if (q && !`${u.full_name ?? ""} ${u.email ?? ""} ${u.role ?? ""} ${u.department ?? ""}`.toLowerCase().includes(q)) return false;
        if (roleFilter && staffRoleKey(u.role) !== roleFilter) return false;
        return true;
      });
  }, [users, empSearch, roleFilter]);

  const handleCreateEmployee = async () => {
    if (!nf.name.trim() || !nf.email.trim()) return toast.error("Name and Email are required");
    if (nf.role === "none" || !nf.role) return toast.error("Role is required");
    if (ROLES_REQUIRING_DEPARTMENT.has(nf.role) && nf.dept === "none") {
      return toast.error("Department is required for this role");
    }

    setSaving("new");
    try {
      // Staff invitation + role authority belong to Core. No browser-side
      // signUp, privilege-bearing table upsert or emailed password is allowed.
      const { data, error } = await supabase.functions.invoke("admin-provision-user", {
        body: {
          mode: "invite",
          email: nf.email.trim(),
          displayName: nf.name.trim(),
          roleKey: nf.role,
          department: nf.dept === "none" ? undefined : nf.dept,
          designation: nf.designation.trim() || undefined,
        },
      });
      if (error) throw new Error(await staffInviteFailureMessage(error));
      assertStaffInviteResponse(data);

      setInvitedEmployee({ email: nf.email.trim(), role: nf.role });
      setShowCredentialsModal(true);
      setShowModal(false);
      setWizardStep(1);
      setNf({ name: "", email: "", dept: "none", designation: "", role: "none" });
      toast.success("Staff role provisioned. New users receive a secure invitation link.");
      void fetchData({ silent: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Secure staff invitation failed");
    } finally {
      setSaving(null);
    }
  };

  const closeAccessAction = () => {
    setAccessAction(null);
    setAccessReason("");
  };

  const handleArchiveEmployee = async () => {
    if (!accessAction) return;
    const { target, kind } = accessAction;
    const reason = accessReason.trim();
    if (!reason) return toast.error("Enter a reason.");
    const label = target.full_name || target.email;
    setSavingAccess(true);
    try {
      if (kind === "archive") {
        await deactivateStaff(target.id, reason);
        toast.success(`${label} archived`);
      } else {
        await revokeStaffAccess(target.id, reason);
        toast.success(`Access revoked for ${label}`);
      }
      closeAccessAction();
      await fetchData({ silent: true });
    } catch (error) {
      toast.error(`${kind === "archive" ? "Archive" : "Revoke"} failed: ${errorMessage(error)}`);
    } finally {
      setSavingAccess(false);
    }
  };

  /**
   * Role, sales flag and commission share one governed Core write. Pass a null role to keep the
   * stored one. Returns false if it was not saved.
   */
  const saveStaffRole = async (
    target: UserRow,
    newRole: string | null,
    options: { isSalesExecutive?: boolean; commissionRate?: number },
    successMessage: string,
  ): Promise<boolean> => {
    if (savingStaffRef.current.has(target.id)) return false;
    savingStaffRef.current.add(target.id);
    setSavingStaffIds(new Set(savingStaffRef.current));
    try {
      let role = newRole;
      if (role === null) {
        // Core needs the role with every save. Read it now so a stale screen cannot restore an old one.
        const { data, error } = await supabase.from("users").select("role").eq("id", target.id).maybeSingle();
        if (error) throw error;
        role = data?.role ?? null;
      }
      if (!role) throw new Error("Assign a role first.");
      const saved = await setStaffRole(target.id, role, options);
      setUsers((prev) =>
        prev.map((x) =>
          x.id === target.id
            ? {
                ...x,
                role: saved.role,
                is_sales_executive: saved.isSalesExecutive,
                commission_rate_percentage: saved.commissionRate,
              }
            : x,
        ),
      );
      toast.success(successMessage);
      return true;
    } catch (error) {
      toast.error(`Not saved: ${errorMessage(error)}`);
      return false;
    } finally {
      savingStaffRef.current.delete(target.id);
      setSavingStaffIds(new Set(savingStaffRef.current));
    }
  };

  const openRolePermEdit = (role: RoleRow) => {
    setSelectedRoleId(role.id);
    setRolePermsEditing(getRolePermIds(role.id));
  };

  const toggleRolePerm = (permId: string) =>
    setRolePermsEditing((prev) => (prev.includes(permId) ? prev.filter((x) => x !== permId) : [...prev, permId]));

  const saveRolePerms = async () => {
    if (!selectedRoleId) return;
    setSavingRole(true);
    try {
      const current = getRolePermIds(selectedRoleId);
      const added = rolePermsEditing.filter((id) => !current.includes(id));
      const removed = current.filter((id) => !rolePermsEditing.includes(id));
      // Add before removing, so a failed write never leaves the role with no permissions.
      if (added.length > 0) {
        const inserted = await supabase
          .from("role_permission_map")
          .insert(added.map((pid) => ({ role_id: selectedRoleId, permission_id: pid })))
          .select("id");
        assertMutationPersisted("insert", inserted, "Add permissions");
      }
      if (removed.length > 0) {
        const deleted = await supabase
          .from("role_permission_map")
          .delete()
          .eq("role_id", selectedRoleId)
          .in("permission_id", removed)
          .select("id");
        assertMutationPersisted("delete", deleted, "Remove permissions");
        if ((deleted.data ?? []).length !== removed.length) {
          throw new Error("Only some permissions were removed.");
        }
      }
      toast.success("Permissions saved");
      setSelectedRoleId(null);
    } catch (error) {
      toast.error(`Permissions not fully saved: ${errorMessage(error)}`);
    } finally {
      // Reload either way: the first of the two writes may have been saved.
      await fetchData({ silent: true });
      setSavingRole(false);
    }
  };

  if (loading)
    return (
      <div className="flex justify-center py-20">
        <Loader2 size={24} className="animate-spin text-primary" />
      </div>
    );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-display-h2 text-foreground">User & Role Control</h1>
        <button
          onClick={() => { setWizardStep(1); setShowModal(true); }}
          className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors shadow-sm"
        >
          <UserPlus size={14} /> Invite Employee
        </button>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="bg-muted/50 rounded-xl p-1">
          <TabsTrigger value="employees" className="text-ui-label rounded-lg">
            Employees
          </TabsTrigger>
          <TabsTrigger value="companies" className="text-ui-label rounded-lg">
            Client Directory
          </TabsTrigger>
          <TabsTrigger value="roles" className="text-ui-label rounded-lg">
            Roles & Permissions
          </TabsTrigger>
        </TabsList>

        <TabsContent value="employees">
          {/* Search + filter bar */}
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={empSearch}
                onChange={(e) => setEmpSearch(e.target.value)}
                aria-label="Search users" placeholder="Search by name, email, role, dept…"
                className="pl-8 h-9 text-sm rounded-lg"
              />
            </div>
            <select
              aria-label="Filter by role" value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="h-9 rounded-lg border border-border bg-card px-3 text-sm focus:ring-1 focus:ring-primary focus:outline-none cursor-pointer"
            >
              <option value="">All Roles</option>
              <StaffRoleOptions />
            </select>
            {(empSearch || roleFilter) && (
              <button
                onClick={() => { setEmpSearch(""); setRoleFilter(""); }}
                className="h-9 px-3 rounded-lg text-xs font-semibold text-muted-foreground hover:text-foreground border border-border hover:border-foreground/30 transition-colors"
              >
                Clear
              </button>
            )}
            <span className="text-xs text-muted-foreground ml-1">
              {filteredUsers.length} employee{filteredUsers.length !== 1 ? "s" : ""}
            </span>
          </div>
          {filteredUsers.length === 0 ? (
            <div className="bg-card border border-border rounded-xl p-8 text-center">
              <p className="text-sm text-muted-foreground">{empSearch || roleFilter ? "No employees match the current filters." : "No active employees found."}</p>
            </div>
          ) : (
            <div className="rounded-xl overflow-hidden border border-border bg-card shadow-sm">
              <div className="overflow-x-auto">
                <PhoneCards><table className="w-full">
                  <thead>
                    <tr className="bg-muted/30 whitespace-nowrap">
                      <th className="text-left px-5 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Name
                      </th>
                      <th className="text-left px-5 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Email
                      </th>
                      <th className="text-left px-5 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Mobile
                      </th>
                      <th className="text-left px-5 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Role
                      </th>
                      <th className="text-left px-5 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Dept
                      </th>
                      <th className="text-left px-5 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Status
                      </th>
                      <th className="text-center px-5 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Sales Exec
                      </th>
                      {currentUserRole === "super_admin" && (
                        <th className="text-right px-5 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          Comm %
                        </th>
                      )}
                      <th className="text-right px-5 py-4 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredUsers.map((u) => {
                      const st =
                        INVITE_STATUS_LABELS[u.invite_status ?? (u.is_active ? "active" : "inactive")] ??
                        INVITE_STATUS_LABELS.active;
                      return (
                        <tr key={u.id} className="hover:bg-muted/20 transition-colors">
                          <td className="px-5 py-4 text-sm text-foreground font-semibold whitespace-nowrap">
                            {u.full_name || u.email || "—"}
                          </td>
                          <td className="px-5 py-4 text-sm text-muted-foreground whitespace-nowrap">
                            {u.email ?? "—"}
                          </td>
                          <td className="px-5 py-4 text-sm text-muted-foreground whitespace-nowrap font-number">
                            {u.mobile_number || "—"}
                          </td>
                          <td className="px-5 py-4 min-w-[240px]">
                            {/* Native Select for maximum performance in lists */}
                            <select
                              aria-label={`Role of ${u.full_name || u.email || "employee"}`}
                              value={staffRoleKey(u.role)}
                              disabled={savingStaffIds.has(u.id)}
                              onChange={(e) => {
                                const newRole = e.target.value;
                                const who = u.full_name || u.email || "this employee";
                                const question = `Change ${who}'s role from ${staffRoleLabel(staffRoleKey(u.role))} to ${staffRoleLabel(newRole)}?`;
                                if (!window.confirm(question)) return;
                                void saveStaffRole(
                                  u,
                                  newRole,
                                  {},
                                  `${u.full_name || u.email} → ${staffRoleLabel(newRole)}`,
                                );
                              }}
                              className="w-full bg-transparent text-sm font-medium border border-border rounded-lg py-1.5 px-2 focus:ring-1 focus:ring-primary focus:outline-none appearance-none cursor-pointer"
                            >
                              <option value="" disabled>
                                Select Role...
                              </option>
                              {u.role && !isAssignableStaffRole(u.role) && (
                                <option value={staffRoleKey(u.role)} disabled>{staffRoleLabel(u.role)}</option>
                              )}
                              <StaffRoleOptions />
                            </select>
                          </td>
                          <td className="px-5 py-4 text-sm font-medium text-muted-foreground whitespace-nowrap">
                            {u.department ?? "—"}
                          </td>
                          <td className="px-5 py-4 whitespace-nowrap">
                            <span
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wide ${st.color}`}
                            >
                              {st.label}
                            </span>
                          </td>
                          <td className="px-5 py-4 text-center">
                            <Switch
                              aria-label={`Sales Exec: ${u.full_name || u.email || "employee"}`}
                              checked={!!u.is_sales_executive}
                              disabled={savingStaffIds.has(u.id)}
                              onCheckedChange={(checked) => {
                                void saveStaffRole(
                                  u,
                                  null,
                                  { isSalesExecutive: checked },
                                  `${u.full_name || u.email} ${checked ? "enabled" : "disabled"} as Sales Exec`,
                                );
                              }}
                            />
                          </td>
                          {currentUserRole === "super_admin" && (
                            <td className="px-5 py-4 text-right">
                              {u.is_sales_executive || staffRoleKey(u.role) === "sales_executive" ? (
                                <Input
                                  type="number"
                                  aria-label={`Commission percentage for ${u.full_name || u.email}`}
                                  min="0"
                                  max="100"
                                  step="0.5"
                                  className="w-20 h-8 text-xs font-bold text-right ml-auto"
                                  defaultValue={u.commission_rate_percentage ?? 0}
                                  disabled={savingStaffIds.has(u.id)}
                                  onBlur={async (e) => {
                                    const input = e.currentTarget;
                                    const savedRate = u.commission_rate_percentage ?? 0;
                                    const newRate = parseFloat(input.value) || 0;
                                    if (newRate === savedRate) return;
                                    const ok = await saveStaffRole(
                                      u,
                                      null,
                                      { commissionRate: newRate },
                                      "Commission updated",
                                    );
                                    if (!ok) input.value = String(savedRate);
                                  }}
                                />
                              ) : (
                                <span className="text-xs text-muted-foreground">—</span>
                              )}
                            </td>
                          )}
                          <td className="px-5 py-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {(u.invite_status === "active" || (u.is_active && !u.invite_status)) && (
                                <>
                                  <button
                                    title="Revoke Access"
                                    className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                                    onClick={() => {
                                      setAccessAction({ kind: "revoke", target: u });
                                    }}
                                  >
                                    <LockKeyhole size={14} />
                                  </button>
                                  <button
                                    title="Send Magic Login Link"
                                    className="p-1.5 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                                    onClick={async () => {
                                      if (!u.email) return toast.error("No email");
                                      const { error } = await supabase.auth.signInWithOtp({
                                        email: u.email,
                                        options: {
                                          emailRedirectTo: `${window.location.origin}/staff/login?manual_auth=true`,
                                          shouldCreateUser: false,
                                        },
                                      });
                                      if (error) return toast.error(`Magic link not sent: ${error.message}`);
                                      toast.success(`Magic link sent to ${u.email}`);
                                    }}
                                  >
                                    <Mail size={14} />
                                  </button>
                                </>
                              )}
                              <button
                                title="Archive Employee"
                                className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                                onClick={() => { setAccessAction({ kind: "archive", target: u }); }}
                              >
                                <Archive size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></PhoneCards>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="companies">
          <div className="rounded-xl border border-border bg-card p-8 flex flex-col items-center text-center gap-4 shadow-sm">
            <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
              <Building2 size={22} className="text-primary" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-foreground">Client & Credit Management</h3>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm">
                B2B client directory, credit limits, approval pipeline, slab assignment, and account manager assignment are managed in Client Governance.
              </p>
            </div>
            <Link
              to="/admin/clients"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              <ExternalLink size={14} /> Go to Client Governance
            </Link>
          </div>
        </TabsContent>

        <TabsContent value="roles">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {roles.map((r) => {
              const permIds = getRolePermIds(r.id);
              const permModules = [
                ...new Set(allPermissions.filter((p) => permIds.includes(p.id)).map((p) => p.module_name)),
              ];
              return (
                <div
                  key={r.id}
                  className="bg-card border border-border rounded-2xl p-6 shadow-sm hover:shadow-md transition-shadow"
                >
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-lg font-serif font-bold text-foreground">{r.role_name}</h3>
                  </div>
                  <p className="text-xs font-medium text-muted-foreground mb-4 uppercase tracking-wider">
                    {r.role_key} • {permIds.length} perms
                  </p>
                  <div className="flex flex-wrap gap-2 mb-6">
                    {permModules.map((m) => (
                      <span
                        key={m}
                        className="text-[10px] font-bold px-2 py-1 rounded bg-muted/50 text-foreground border border-border"
                      >
                        {m}
                      </span>
                    ))}
                  </div>
                  <button
                    onClick={() => openRolePermEdit(r)}
                    className="w-full py-2.5 rounded-lg text-xs font-bold bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground transition-colors border border-primary/20"
                  >
                    Edit Permissions
                  </button>
                </div>
              );
            })}
          </div>
        </TabsContent>
      </Tabs>

      {/* 1. NATIVE EDIT PERMISSIONS MODAL */}
      {!!selectedRoleId && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4"
          onClick={() => setSelectedRoleId(null)}
        >
          <div
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-card border border-border rounded-3xl p-6 shadow-2xl relative animate-in fade-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setSelectedRoleId(null)}
              className="absolute top-6 right-6 p-2 rounded-full hover:bg-muted transition-colors"
            >
              <X size={20} className="text-muted-foreground" />
            </button>
            <div className="mb-6 pr-8">
              <h2 className="text-2xl font-serif font-bold text-foreground">
                Edit Permissions: {roles.find((r) => r.id === selectedRoleId)?.role_name}
              </h2>
            </div>
            <div className="space-y-4">
              {MODULES.map((mod) => {
                const modPerms = permsByModule(mod);
                if (modPerms.length === 0) return null;
                return (
                  <div key={mod} className="border border-border rounded-xl p-4 bg-muted/20">
                    <p className="text-sm font-bold text-foreground mb-3">{mod}</p>
                    <div className="grid grid-cols-2 gap-2">
                      {modPerms.map((p) => (
                        <label
                          key={p.id}
                          className="flex items-center gap-3 text-sm font-medium text-muted-foreground cursor-pointer p-2 rounded-lg hover:bg-white hover:shadow-sm border border-transparent hover:border-border transition-all"
                        >
                          <Checkbox
                            checked={rolePermsEditing.includes(p.id)}
                            onCheckedChange={() => toggleRolePerm(p.id)}
                            className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                          />
                          <span>{p.permission_name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
              <button
                onClick={saveRolePerms}
                disabled={savingRole}
                className="w-full mt-6 py-3.5 rounded-xl bg-primary text-primary-foreground font-bold text-sm shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all disabled:opacity-50"
              >
                {savingRole ? <Loader2 size={16} className="animate-spin mx-auto" /> : "Save Security Matrix"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. NATIVE INVITE EMPLOYEE MODAL */}
      {showModal && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4"
          onClick={() => setShowModal(false)}
        >
          <div
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-card border border-border rounded-3xl p-6 md:p-8 shadow-2xl relative animate-in fade-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setShowModal(false)}
              className="absolute top-6 right-6 p-2 rounded-full hover:bg-muted transition-colors"
            >
              <X size={20} className="text-muted-foreground" />
            </button>
            <div className="mb-2 pr-8 flex items-center gap-3">
              <h2 className="text-2xl font-serif font-bold text-foreground">Invite Employee</h2>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Step {wizardStep} of 2
              </span>
            </div>
            {wizardStep === 1 && (
            <div className="space-y-5 mt-6">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Full Name *
                  </Label>
                  <Input
                    value={nf.name}
                    onChange={(e) => setNf((p) => ({ ...p, name: e.target.value }))}
                    className="rounded-xl h-11 border-border focus-visible:ring-primary"
                    placeholder="Full name"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Email *</Label>
                  <Input
                    value={nf.email}
                    onChange={(e) => setNf((p) => ({ ...p, email: e.target.value }))}
                    className="rounded-xl h-11 border-border focus-visible:ring-primary"
                    placeholder="email@oasis.com"
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground rounded-lg border border-border bg-muted/30 p-3">
                This invitation uses a secure email activation link, never a temporary password.
                Phone, commission and other profile details are not recorded during this secure invitation.
                Complete them through an authorised staff profile process after onboarding.
              </p>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Role *</Label>
                  <select
                    value={nf.role}
                    onChange={(e) => handleNewRoleChange(e.target.value)}
                    className="flex h-11 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm focus:ring-1 focus:ring-primary focus:outline-none appearance-none cursor-pointer"
                  >
                    <option value="none" className="hidden" disabled>
                      Select role...
                    </option>
                    <StaffRoleOptions />
                  </select>
                </div>
              </div>
              {ROLES_REQUIRING_DEPARTMENT.has(nf.role) && (
                <div className="space-y-2 pt-2 border-t border-border">
                  <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                    <Building2 size={14} className="text-primary" /> Department <span className="text-destructive">*</span>
                  </Label>
                  <select
                    value={nf.dept}
                    onChange={(e) => setNf((p) => ({ ...p, dept: e.target.value }))}
                    className="flex h-11 w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-sm focus:ring-1 focus:ring-primary focus:outline-none appearance-none cursor-pointer"
                  >
                    <option value="none" disabled>
                      Select department…
                    </option>
                    {DEPARTMENTS.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Designation
                </Label>
                <Input
                  value={nf.designation}
                  onChange={(e) => setNf((p) => ({ ...p, designation: e.target.value }))}
                  className="rounded-xl h-11 border-border focus-visible:ring-primary"
                  placeholder="Job title (optional)"
                />
              </div>
              <button
                onClick={() => {
                  if (!nf.name.trim() || !nf.email.trim()) return toast.error("Name and Email are required");
                  if (nf.role === "none" || !nf.role) return toast.error("Role is required");
                  if (ROLES_REQUIRING_DEPARTMENT.has(nf.role) && nf.dept === "none") return toast.error("Department is required");
                  setWizardStep(2);
                }}
                className="w-full mt-4 py-3.5 rounded-xl bg-primary text-primary-foreground font-bold text-sm shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all"
              >
                Review Details →
              </button>
            </div>
            )}
            {wizardStep === 2 && (
              <div className="space-y-5 mt-6">
                <div className="rounded-2xl border border-border bg-muted/20 p-5 space-y-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                    Confirm employee details
                  </p>
                  {[
                    { label: "Full Name", value: nf.name },
                    { label: "Email", value: nf.email },
                    { label: "Activation", value: "Secure email invitation" },
                    { label: "Role", value: staffRoleLabel(nf.role) },
                    ...(ROLES_REQUIRING_DEPARTMENT.has(nf.role) ? [{ label: "Department", value: nf.dept === "none" ? "—" : nf.dept }] : []),
                    { label: "Designation", value: nf.designation || "—" },
                  ].map((row) => (
                    <div key={row.label} className="flex items-center justify-between text-sm border-b border-border/50 pb-2 last:border-0">
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{row.label}</span>
                      <span className={`text-foreground font-medium`}>{row.value}</span>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-3 mt-4">
                  <button
                    onClick={() => setWizardStep(1)}
                    disabled={saving === "new"}
                    className="py-3.5 rounded-xl bg-muted text-foreground font-bold text-sm hover:bg-muted/70 transition-all disabled:opacity-50"
                  >
                    ← Back
                  </button>
                  <button
                    onClick={handleCreateEmployee}
                    disabled={saving === "new"}
                    className="py-3.5 rounded-xl bg-primary text-primary-foreground font-bold text-sm shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all disabled:opacity-50"
                  >
                    {saving === "new" ? <Loader2 size={16} className="animate-spin mx-auto" /> : "Send Secure Invitation"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. SECURE INVITATION RESULT (never show or email passwords) */}
      {showCredentialsModal && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4"
          onClick={() => setShowCredentialsModal(false)}
        >
          <div
            className="w-full max-w-md bg-card border border-border rounded-3xl p-6 shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setShowCredentialsModal(false)}
              className="absolute top-6 right-6 p-2 rounded-full hover:bg-muted"
              aria-label="Close invitation result"
            >
              <X size={20} className="text-muted-foreground" />
            </button>
            <h2 className="text-xl font-serif font-bold text-foreground mb-3">
              Employee Role Provisioned
            </h2>
            {invitedEmployee && (
              <div className="space-y-3 text-sm">
                <p><strong>Email:</strong> {invitedEmployee.email}</p>
                <p><strong>Role:</strong> {staffRoleLabel(invitedEmployee.role)}</p>
                <p className="text-muted-foreground">
                  New accounts receive a secure Supabase invitation email. For an existing
                  identity, use its separate governed login-link process. Email delivery
                  and employee activation have not been independently confirmed here.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. ARCHIVE / REVOKE EMPLOYEE — HARD CONFIRM */}
      {accessAction && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 p-4"
          onClick={() => { if (!savingAccess) closeAccessAction(); }}
        >
          <div
            className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-card border border-destructive/40 rounded-3xl p-6 shadow-2xl relative animate-in fade-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 mb-4">
              <div className="p-2 rounded-full bg-destructive/10 text-destructive shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h2 className="text-xl font-serif font-bold text-foreground">
                  {accessAction.kind === "archive" ? "Archive Employee?" : "Revoke Access?"}
                </h2>
                <p className="text-xs text-muted-foreground mt-1 uppercase tracking-wider">
                  {accessAction.kind === "archive" ? "This action is irreversible" : "The employee record is kept"}
                </p>
              </div>
            </div>
            <div className="bg-muted/40 border border-border rounded-xl p-4 mb-5">
              <p className="text-sm font-bold text-foreground">
                {accessAction.target.full_name || accessAction.target.email}
              </p>
              <p className="text-xs text-muted-foreground">{accessAction.target.email}</p>
            </div>
            <p className="text-sm text-muted-foreground mb-5">
              {accessAction.kind === "archive" ? (
                <>
                  This will <strong className="text-destructive">permanently remove their access to the portal</strong>.
                  Their profile status will be set to <code className="px-1 rounded bg-muted">rejected</code> and their
                  user record will be deactivated.
                </>
              ) : (
                <>This will <strong className="text-destructive">stop their access to the portal</strong>.</>
              )}
            </p>
            <div className="mb-5">
              <Label htmlFor="staff-access-reason">Reason *</Label>
              <Input
                id="staff-access-reason"
                value={accessReason}
                onChange={(e) => { setAccessReason(e.target.value); }}
                disabled={savingAccess}
                className="mt-1.5"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={closeAccessAction}
                disabled={savingAccess}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-muted-foreground hover:bg-muted transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={handleArchiveEmployee}
                disabled={savingAccess || !accessReason.trim()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-destructive text-destructive-foreground hover:opacity-90 transition-all disabled:opacity-50"
              >
                {savingAccess ? <Loader2 size={14} className="animate-spin" /> : accessAction.kind === "archive" ? <Archive size={14} /> : <LockKeyhole size={14} />}
                {accessAction.kind === "archive" ? "Archive Permanently" : "Revoke Access"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminUsers;
