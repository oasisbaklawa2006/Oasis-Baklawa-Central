import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { createFakeDb } from "@/test/fakeSupabaseWrites";
import AdminAudit from "../AdminAudit";

const h = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof createFakeDb>,
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/integrations/supabase/client", async () => {
  h.db = (await import("@/test/fakeSupabaseWrites")).createFakeDb();
  return { supabase: h.db.client };
});
vi.mock("sonner", () => ({ toast: h.toast }));

beforeEach(() => {
  vi.clearAllMocks();
  h.db.reset();
  h.db.client.rpc.mockReset();
});

async function archive() {
  render(<AdminAudit />);
  fireEvent.click(await screen.findByRole("button", { name: /Archive Old Logs/ }));
}
const batch = (archived: number, remaining: number) => ({ data: { archived, remaining }, error: null });

describe("AdminAudit archive", () => {
  it("archives in Core until nothing old remains, without touching the tables itself", async () => {
    h.db.client.rpc.mockResolvedValueOnce(batch(5000, 12)).mockResolvedValueOnce(batch(12, 0));
    await archive();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Archived 5012 log(s) older than 90 days."));
    expect(h.db.client.rpc).toHaveBeenCalledTimes(2);
    expect(h.db.writes()).toEqual([]);
  });

  it("says so when there is nothing to archive", async () => {
    h.db.client.rpc.mockResolvedValueOnce(batch(0, 0));
    await archive();
    await waitFor(() => expect(h.toast.info).toHaveBeenCalledWith("No logs older than 90 days to archive."));
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("reports how many were archived when a later batch fails", async () => {
    h.db.client.rpc.mockResolvedValueOnce(batch(5000, 12))
      .mockResolvedValueOnce({ data: null, error: { code: "42501", message: "AUDIT_ARCHIVE_ADMIN_REQUIRED" } });
    await archive();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(
      "Archived 5000 log(s), then stopped: Only an active admin can archive audit logs.",
    ));
    expect(h.toast.success).not.toHaveBeenCalled();
  });
});
