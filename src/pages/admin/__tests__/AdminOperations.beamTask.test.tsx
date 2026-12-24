import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { createFakeDb } from "@/test/fakeSupabaseWrites";
import AdminOperations from "../AdminOperations";

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof createFakeDb>,
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock("@/integrations/supabase/client", async () => {
  h.db = (await import("@/test/fakeSupabaseWrites")).createFakeDb();
  return { supabase: h.db.client };
});
vi.mock("@/components/TopNavBar", () => ({ default: () => null }));
vi.mock("sonner", () => ({ toast: h.toast }));

const saved = { data: { job_id: "j1", already_applied: false }, error: null };
const lost = { data: null, error: { code: "", message: "TypeError: Failed to fetch" } };
const denied = { data: null, error: { code: "42501", message: "INTERNAL_TASK_ROLE_REQUIRED" } };
const notReleased = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };

beforeEach(() => {
  vi.clearAllMocks();
  h.db.reset();
  h.db.client.rpc.mockReset();
  h.db.respondWith((call) => call.table === "products"
    ? { data: [{ id: "p1", name: "Pista Baklawa", factory_inventory: [{ quantity: 10 }] }] }
    : { data: [], count: 0 });
});

const send = (name = "Beam to TV") => fireEvent.click(screen.getByRole("button", { name }));
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
async function beam() {
  render(<MemoryRouter><AdminOperations /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Beam Task" }));
  fill("Product", "p1");
  fill("Quantity", "12");
  fill("Target Dept.", "ARABIC_SWEETS");
  send();
}
const sent = (call: number) => h.db.client.rpc.mock.calls.at(call);

describe("AdminOperations beam task", () => {
  it("creates a production task through Core and never writes a sales order", async () => {
    h.db.client.rpc.mockResolvedValue(saved);
    await beam();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith(expect.stringContaining("Arabic Sweets")));
    expect(h.db.client.rpc).toHaveBeenCalledTimes(1);
    expect(sent(0)?.[0]).toBe("create_internal_production_task_v1");
    expect(sent(0)?.[1]).toMatchObject({
      p_product_id: "p1", p_department: "ARABIC_SWEETS", p_quantity: 12, p_task_type: "standby",
    });
    expect(h.db.writes()).toEqual([]);
    expect(screen.queryByRole("button", { name: "Beam to TV" })).not.toBeInTheDocument();
  });

  it("shows why Core refused the task and keeps the form editable", async () => {
    h.db.client.rpc.mockResolvedValue(denied);
    await beam();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("Your role cannot send factory tasks")));
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Quantity")).toBeEnabled();
  });

  it("says nothing was saved while the Core release is not live", async () => {
    h.db.client.rpc.mockResolvedValue(notReleased);
    await beam();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("Nothing was changed")));
  });

  it("resends an unconfirmed task unchanged, with the same key", async () => {
    h.db.client.rpc.mockResolvedValueOnce(lost).mockResolvedValueOnce(denied).mockResolvedValueOnce(saved);
    await beam();
    await screen.findByRole("button", { name: "Send again" });
    expect(screen.getByLabelText("Quantity")).toBeDisabled();
    send("Send again");
    await waitFor(() => expect(h.toast.error.mock.lastCall?.[0]).toContain("still not confirmed"));
    send("Send again");
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    expect(sent(1)).toEqual(sent(0));
    expect(sent(2)).toEqual(sent(0));
  });

  it("locks every field while the task is being sent", async () => {
    h.db.client.rpc.mockReturnValue(new Promise(() => {}));
    await beam();
    for (const label of ["Priority / Task Type", "Product", "Quantity", "Target Dept."]) {
      expect(screen.getByLabelText(label)).toBeDisabled();
    }
  });

  it("asks for the missing details instead of doing nothing", async () => {
    render(<MemoryRouter><AdminOperations /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Beam Task" }));
    send();
    expect(h.toast.error).toHaveBeenCalled();
    expect(h.db.client.rpc).not.toHaveBeenCalled();
  });
});
