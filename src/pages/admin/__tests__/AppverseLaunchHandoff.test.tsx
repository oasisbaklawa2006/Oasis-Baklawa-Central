import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import AppverseLaunchHandoff from "../AppverseLaunchHandoff";
import AppverseLaunch from "../AppverseLaunch";

let mockRole: string | null = "SUPER_ADMIN";
const mockWhatsAppPermissions = new Set<string>();

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ role: mockRole }),
}));
vi.mock("@/hooks/useWhatsAppPermissions", () => ({
  useWhatsAppPermissions: () => ({ permissions: mockWhatsAppPermissions, loading: false, error: null }),
}));

function renderHandoff(initialPath: string) {
  const router = createMemoryRouter(
    [
      { path: "/admin/appverse-launch", element: <AppverseLaunch /> },
      { path: "/admin/appverse-launch/handoff/:destinationKey", element: <AppverseLaunchHandoff /> },
    ],
    { initialEntries: [initialPath] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe("AppverseLaunchHandoff (L02)", () => {
  it("shows the separate-session notice and a continue link to the real destination for a permitted handoff", async () => {
    mockRole = "SUPER_ADMIN";
    renderHandoff("/admin/appverse-launch/handoff/trace");
    expect(await screen.findByText("Destination sign-in")).toBeInTheDocument();
    expect(screen.getByText("Separate session")).toBeInTheDocument();
    expect(screen.getByTestId("handoff-continue")).toHaveAttribute("href", "/admin/scan-timeline");
  });

  it("redirects back to the launch page for an in-session destination key (not a separate-session handoff)", async () => {
    mockRole = "SUPER_ADMIN";
    renderHandoff("/admin/appverse-launch/handoff/order-management");
    expect(await screen.findByText("Appverse launch")).toBeInTheDocument();
  });

  it("redirects back to the launch page when the role is not actually permitted for this destination", async () => {
    mockRole = "UNKNOWN_ROLE";
    renderHandoff("/admin/appverse-launch/handoff/trace");
    expect(await screen.findByText("Appverse launch")).toBeInTheDocument();
  });

  it("redirects back to the launch page for an unknown destination key", async () => {
    mockRole = "SUPER_ADMIN";
    renderHandoff("/admin/appverse-launch/handoff/not-a-real-destination");
    expect(await screen.findByText("Appverse launch")).toBeInTheDocument();
  });
});
