import { describe, expect, it, vi } from "vitest";
import { listReorderReminders, refreshReorderReminders, updateReorderReminder } from "../reorderReminderContract";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const ID = "11111111-1111-4111-8111-111111111111";
const answering = (data: unknown, error: { code?: string; message?: string } | null = null) => ({ rpc: vi.fn().mockResolvedValue({ data, error }) });

describe("reorder reminder contract", () => {
  it("reads reminders and refuses a list with an unreadable row", async () => {
    const row = { alert_id: ID, company_id: ID, company_name: "Test Sweets", expected_on: "2026-12-20", status: "open" };
    expect(await listReorderReminders(answering([row]))).toMatchObject({ ok: true, value: [{ companyName: "Test Sweets", expectedOn: "2026-12-20" }] });
    expect(await listReorderReminders(answering([row, { ...row, status: "converted" }]))).toEqual({ ok: false, failure: "unknown" });
  });

  it("sends a snooze date only when snoozing", async () => {
    const client = answering({ status: "contacted" });
    await updateReorderReminder(client, { id: ID, action: "contacted", note: " ", snoozedUntil: "2027-01-05" });
    expect(client.rpc).toHaveBeenCalledWith("update_reorder_alert_v1", { p_alert_id: ID, p_status: "contacted", p_note: null, p_snoozed_until: null });
  });

  it("separates a missing function from a refused role", async () => {
    expect(await refreshReorderReminders(answering(null, { code: "PGRST202", message: "x" }))).toEqual({ ok: false, failure: "unavailable" });
    expect(await refreshReorderReminders(answering(null, { code: "42501", message: "REORDER_ROLE_REQUIRED" }))).toEqual({ ok: false, failure: "forbidden" });
  });
});
