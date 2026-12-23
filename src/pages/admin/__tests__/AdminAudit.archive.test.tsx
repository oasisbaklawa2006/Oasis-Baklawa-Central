import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminAudit from "../AdminAudit";

const h = vi.hoisted(() => ({
  from: vi.fn(), insert: vi.fn(), purge: vi.fn(),
  readArchive: vi.fn(), toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: h.from } }));
vi.mock("sonner", () => ({ toast: h.toast }));

const source = {
  id: "audit-1", created_at: "2026-01-01T00:00:00+00:00", action_type: "update",
  actor_id: null, module_name: "test", entity_name: null, entity_id: null,
  old_value: { a: 1, b: 2 }, new_value: null, reason: null, risk_level: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  h.insert.mockReturnValue({ select: async () => ({ data: [{ id: source.id }], error: null }) });
  h.purge.mockReturnValue({ in: () => ({ select: async () => ({ data: [{ id: source.id }], error: null }) }) });
  h.from.mockImplementation((table: string) => {
    if (table === "archive_logs") {
      return { select: () => ({ in: h.readArchive }), insert: h.insert };
    }
    return {
      select: () => ({
        order: () => ({ limit: async () => ({ data: [], error: null }) }),
        lt: () => ({ order: () => ({ limit: async () => ({ data: [source], error: null }) }) }),
      }),
      delete: h.purge,
    };
  });
});

async function archive() {
  render(<AdminAudit />);
  fireEvent.click(await screen.findByRole("button", { name: /Archive Old Logs/ }));
}

describe("AdminAudit bounded recovery", () => {
  it("copies missing evidence and confirms it before purging", async () => {
    h.readArchive.mockResolvedValueOnce({ data: [], error: null });
    h.readArchive.mockResolvedValueOnce({ data: [{ ...source, archived_at: "2026-12-24T00:00:00Z" }], error: null });
    await archive();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    expect(h.insert).toHaveBeenCalledWith([source]);
    expect(h.purge).toHaveBeenCalledOnce();
  });

  it("resumes a previously copied batch without inserting duplicate evidence", async () => {
    h.readArchive.mockResolvedValue({ data: [{ ...source, archived_at: "2026-12-24T00:00:00Z", old_value: { b: 2, a: 1 } }], error: null });
    await archive();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    expect(h.insert).not.toHaveBeenCalled();
    expect(h.purge).toHaveBeenCalledOnce();
  });

  it("refuses to purge when a pre-existing copy differs from the source", async () => {
    h.readArchive.mockResolvedValue({ data: [{ ...source, old_value: { a: 9 } }], error: null });
    await archive();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("Existing archive copies do not match")));
    expect(h.insert).not.toHaveBeenCalled();
    expect(h.purge).not.toHaveBeenCalled();
  });
});
