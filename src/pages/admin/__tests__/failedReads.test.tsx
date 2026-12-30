import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { createFakeDb } from "@/test/fakeSupabaseWrites";
import AdminDashboard from "../AdminDashboard";
import AdminExceptions from "../AdminExceptions";
import { useManagementCommandCenter } from "@/hooks/useManagementCommandCenter";
import { confirmTallyDownload } from "@/lib/management-reporting/tallyDownloadConfirm";

const h = vi.hoisted(() => ({ db: null as unknown as ReturnType<typeof createFakeDb> }));
vi.mock("@/integrations/supabase/client", async () => {
  h.db = (await import("@/test/fakeSupabaseWrites")).createFakeDb();
  return { supabase: h.db.client };
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "me", email: "me@example.test" }, role: "SUPER_ADMIN" }) }));
vi.mock("@/hooks/useScopedRealtimeSubscription", () => ({ useScopedRealtimeSubscription: () => undefined }));

const failing = (table: string) =>
  h.db.respondWith((call) => (call.table === table ? { data: null, error: { message: "permission denied" } } : { data: [] }));

beforeEach(() => h.db.reset());

describe("failed reads are not shown as zero", () => {
  it("executive dashboard says figures are unavailable when orders cannot be read", async () => {
    failing("orders");
    render(<MemoryRouter><AdminDashboard /></MemoryRouter>);
    expect(await screen.findByText(/figures are unavailable/i)).toBeInTheDocument();
    expect(screen.queryByText("Live")).not.toBeInTheDocument();
  });

  it.each(["moq_rules", "orders"])("exception centre marks a failed %s read", async (table) => {
    failing(table);
    render(<MemoryRouter><AdminExceptions /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("—")).toBeInTheDocument());
  });
});

it("never shows old management figures under a newly chosen period", async () => {
  h.db.respondWith(() => ({ data: [], count: 0 }));
  const { result } = renderHook(() => useManagementCommandCenter());
  await waitFor(() => expect(result.current.projection).not.toBeNull());
  h.db.respondWith(() => ({ data: [], count: 0 }));
  void act(() => result.current.setFilters((f) => ({ ...f, periodStart: "2026-01-01T00:00:00.000Z" })));
  expect(result.current.projection).toBeNull();
  await waitFor(() => expect(result.current.projection).not.toBeNull());
});

it("asks before a Tally download, naming the scope and warnings", () => {
  const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
  const ok = confirmTallyDownload({
    periodStart: "2026-12-01T00:00:00.000Z", periodEnd: "2026-12-30T23:59:59.999Z",
    companyLabel: "All companies", orderCount: 2, lineCount: 5, warnings: ["Missing HSN"],
  });
  expect(ok).toBe(false);
  expect(ask).toHaveBeenCalledWith(
    "Download Tally export?\n\nPeriod: 2026-12-01 to 2026-12-30\nCompany: All companies\nOrders: 2\nLines: 5\nWarnings: 1\n- Missing HSN",
  );
  ask.mockRestore();
});
