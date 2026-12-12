import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import AppverseLaunch from "../AppverseLaunch";

let mockRole: string | null = null;
let mockWhatsAppPermissions = new Set<string>();

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ role: mockRole }),
}));
vi.mock("@/hooks/useWhatsAppPermissions", () => ({
  useWhatsAppPermissions: () => ({ permissions: mockWhatsAppPermissions, loading: false, error: null }),
}));

function renderLaunch() {
  const router = createMemoryRouter([{ path: "*", element: <AppverseLaunch /> }]);
  render(<RouterProvider router={router} />);
}

describe("AppverseLaunch (L01 / L04)", () => {
  it("L04: shows the no-permitted-destination empty state for a role with no module grants", () => {
    mockRole = "UNKNOWN_ROLE";
    mockWhatsAppPermissions = new Set();
    renderLaunch();
    expect(screen.getByTestId("appverse-launch-empty")).toBeInTheDocument();
    expect(screen.getByText("No permitted destination")).toBeInTheDocument();
  });

  it("L01: shows only the destinations the role's modules and permissions grant", () => {
    mockRole = "SUPER_ADMIN";
    mockWhatsAppPermissions = new Set(["wa.intake.read"]);
    renderLaunch();
    expect(screen.getByTestId("launch-destination-order-management")).toBeInTheDocument();
    expect(screen.getByTestId("launch-destination-handheld")).toBeInTheDocument();
    expect(screen.getByTestId("launch-destination-whatsapp-inbox")).toBeInTheDocument();
    expect(screen.queryByTestId("appverse-launch-empty")).not.toBeInTheDocument();
  });

  it("L01: routes a separate-session destination (Trace) through the handoff page, not straight to it", () => {
    mockRole = "SUPER_ADMIN";
    mockWhatsAppPermissions = new Set();
    renderLaunch();
    const trace = screen.getByTestId("launch-destination-trace");
    expect(trace).toHaveAttribute("href", "/admin/appverse-launch/handoff/trace");
  });

  it("never shows WhatsApp Inbox without the wa.intake.read permission, even with the support module", () => {
    mockRole = "SUPER_ADMIN";
    mockWhatsAppPermissions = new Set();
    renderLaunch();
    expect(screen.queryByTestId("launch-destination-whatsapp-inbox")).not.toBeInTheDocument();
  });
});
