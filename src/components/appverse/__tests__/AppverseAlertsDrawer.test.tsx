import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AppverseAlertsDrawer from "../AppverseAlertsDrawer";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => query(),
  };
  return { supabase: { from: () => chain } };
});

describe("AppverseAlertsDrawer (H07)", () => {
  it("shows the empty state when there are no critical alerts", async () => {
    query.mockResolvedValueOnce({ data: [], error: null });
    render(<AppverseAlertsDrawer />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Open alerts" }));
    });
    expect(await screen.findByTestId("alerts-drawer-empty")).toBeInTheDocument();
  });

  it("lists each critical alert and includes the read-only Readback section", async () => {
    query.mockResolvedValueOnce({
      data: [{ id: "alert-1", event_type: "dispatch", message_body: "Critical dispatch delay", created_at: null }],
      error: null,
    });
    render(<AppverseAlertsDrawer />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Open alerts" }));
    });
    expect(await screen.findByTestId("alert-item-alert-1")).toHaveTextContent("dispatch · Critical dispatch delay");
    expect(screen.getByText("Readback")).toBeInTheDocument();
    expect(screen.getByText(/never changes an/)).toBeInTheDocument();
  });

  it("shows an error message rather than an empty state when the read fails", async () => {
    query.mockResolvedValueOnce({ data: null, error: { message: "network error" } });
    render(<AppverseAlertsDrawer />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Open alerts" }));
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("network error");
    expect(screen.queryByTestId("alerts-drawer-empty")).not.toBeInTheDocument();
  });
});
