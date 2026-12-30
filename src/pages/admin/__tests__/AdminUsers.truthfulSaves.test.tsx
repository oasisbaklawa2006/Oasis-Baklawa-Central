import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { createFakeDb } from "@/test/fakeSupabaseWrites";
import AdminUsers from "../AdminUsers";

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof createFakeDb>,
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/integrations/supabase/client", async () => {
  h.db = (await import("@/test/fakeSupabaseWrites")).createFakeDb();
  return { supabase: h.db.client };
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
vi.mock("sonner", () => ({ toast: h.toast }));

const employee = { id: "u1", full_name: "Asha", email: "asha@example.test", role: "store_incharge", is_active: true, invite_status: "active" };
const reads: Partial<Record<string, unknown[]>> = {
  users: [employee],
  roles: [{ id: "r1", role_key: "store_incharge", role_name: "Store" }, { id: "r2", role_key: "packing_supervisor", role_name: "Packing Supervisor" }],
  permissions: [
    { id: "p1", permission_key: "a", permission_name: "View orders", module_name: "Orders" },
    { id: "p2", permission_key: "b", permission_name: "Edit orders", module_name: "Orders" },
  ],
  role_permission_map: [{ id: "m1", role_id: "r1", permission_id: "p1" }],
};
let writeResult: (op: string) => { data?: unknown; error?: { message: string } | null } | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  h.db.reset();
  h.db.client.rpc.mockReset();
  writeResult = () => undefined;
  vi.spyOn(window, "confirm").mockReturnValue(true);
  h.db.respondWith((call) => (call.op === "select" ? { data: reads[call.table] ?? [] } : writeResult(call.op)));
});

const mount = async () => {
  render(<MemoryRouter><AdminUsers /></MemoryRouter>);
  await screen.findByText("Asha");
};
const confirmAction = (title: string, button: string) => {
  fireEvent.click(screen.getByTitle(title));
  fireEvent.change(screen.getByLabelText("Reason *"), { target: { value: "Left the company" } });
  const matches = screen.getAllByRole("button", { name: button });
  fireEvent.click(matches[matches.length - 1]);
};

describe("AdminUsers reports only confirmed changes", () => {
  it("shows every employee's current role and offers the roles Core accepts, registered or not", async () => {
    reads.users = [{ ...employee, role: "GATE_SECURITY" }, { ...employee, id: "u2", full_name: "Old", email: "old@example.test", role: "HOD_PACKAGING" }];
    await mount();
    reads.users = [employee];
    expect(screen.getByLabelText("Role of Asha")).toHaveDisplayValue("Gate Security");
    expect(screen.getByLabelText("Role of Old")).toHaveDisplayValue("Hod packaging");
    expect(screen.getAllByRole("option", { name: "Head: Arabic Sweets" }).length).toBeGreaterThan(0);
  });

  it("keeps the employee and shows failure when Core rejects the archive", async () => {
    h.db.client.rpc.mockResolvedValue({ data: null, error: { message: "STAFF_ADMIN_REQUIRED" } });
    await mount();
    confirmAction("Archive Employee", "Archive Permanently");
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Archive failed: Only an active admin can manage staff."));
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(screen.getByText("Archive Employee?")).toBeInTheDocument();
    expect(h.db.writes()).toEqual([]);
  });

  it("reports the archive once Core confirms it", async () => {
    h.db.client.rpc.mockResolvedValue({ data: { user_id: "u1", status: "deactivated" }, error: null });
    await mount();
    confirmAction("Archive Employee", "Archive Permanently");
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Asha archived"));
    expect(h.db.client.rpc).toHaveBeenCalledWith("deactivate_staff_v1", { p_user_id: "u1", p_reason: "Left the company" });
  });

  it("shows an error when revoking access fails", async () => {
    h.db.client.rpc.mockResolvedValue({ data: null, error: { message: "denied" } });
    await mount();
    confirmAction("Revoke Access", "Revoke Access");
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Revoke failed: denied"));
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("does not change a role until the change is confirmed", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    await mount();
    fireEvent.change(screen.getByLabelText("Role of Asha"), { target: { value: "packing_supervisor" } });
    expect(window.confirm).toHaveBeenCalledWith("Change Asha's role from Store In-charge to Packing Supervisor?");
    expect(h.db.client.rpc).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Role of Asha")).toHaveDisplayValue("Store In-charge");
  });

  it("names each sales switch for screen readers", async () => {
    await mount();
    expect(screen.getByRole("switch", { name: "Sales Exec: Asha" })).toBeInTheDocument();
  });

  it("leaves the displayed role unchanged when the role is not saved", async () => {
    h.db.client.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "missing" } });
    await mount();
    fireEvent.change(screen.getAllByDisplayValue("Store In-charge")[0], { target: { value: "packing_supervisor" } });
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("Nothing was changed")));
    expect(screen.queryByDisplayValue("Packing Supervisor")).not.toBeInTheDocument();
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("blocks another change while saving, and sends the stored role with a sales flag change", async () => {
    let finish: (value: unknown) => void = () => undefined;
    h.db.client.rpc.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await mount();
    h.db.respondWith((call) =>
      call.table === "users" && call.filters.some(([method]) => method === "maybeSingle")
        ? { data: { role: "packing_supervisor" } }
        : { data: reads[call.table] ?? [] });
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => { expect(h.db.client.rpc).toHaveBeenCalledWith("set_staff_role_v1", expect.objectContaining({ p_role: "packing_supervisor" })); });
    expect(screen.getByRole("switch")).toBeDisabled();
    expect(screen.getAllByDisplayValue("Store In-charge")[0]).toBeDisabled();

    finish({ data: { user_id: "u1", role: "packing_supervisor", is_sales_executive: true, commission_rate: null }, error: null });
    await waitFor(() => expect(screen.getByRole("switch")).toBeEnabled());
    expect(screen.getByRole("switch")).toBeChecked();
    expect(screen.getByDisplayValue("Packing Supervisor")).toBeInTheDocument();
  });

  const editPermissions = async () => {
    await mount();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Roles & Permissions" }), { button: 0 });
    fireEvent.click(screen.getAllByRole("button", { name: "Edit Permissions" })[0]);
    fireEvent.click(screen.getByLabelText("View orders"));
    fireEvent.click(screen.getByLabelText("Edit orders"));
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
  };

  it("does not remove permissions when adding the new ones wrote nothing", async () => {
    await editPermissions();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("Permissions not fully saved")));
    expect(h.db.writes().map((c) => c.op)).toEqual(["insert"]);
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("saves only the difference", async () => {
    writeResult = () => ({ data: [{ id: "x" }] });
    await editPermissions();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Permissions saved"));
    const [insert, remove] = h.db.writes("role_permission_map");
    expect(insert.payload).toEqual([{ role_id: "r1", permission_id: "p2" }]);
    expect(remove.filters).toContainEqual(["in", "permission_id", ["p1"]]);
  });
});
