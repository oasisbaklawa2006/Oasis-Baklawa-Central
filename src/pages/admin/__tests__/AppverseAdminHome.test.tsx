import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppverseAdminHome from "../AppverseAdminHome";

const state = vi.hoisted(() => ({ role: "DISPATCH_MANAGER", status: "ready" }));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ role: state.role, user: { id: "u1" } }) }));
vi.mock("@/hooks/useWhatsAppPermissions", () => ({ useWhatsAppPermissions: () => ({ loading: false, has: () => false }) }));
vi.mock("@/hooks/useWhatNeedsMeNow", () => ({ useWhatNeedsMeNow: () => ({ enabled: false }) }));
vi.mock("@/hooks/useAttentionItems", () => ({
  useAttentionItems: () => ({ items: [], loading: false, error: null, refresh: vi.fn() }),
}));
vi.mock("@/hooks/useTriageSnoozes", () => ({ useTriageSnoozes: () => ({ snoozedUntilByItemId: new Map() }) }));
vi.mock("@/hooks/useMyTriageItems", () => ({
  useMyTriageItems: () => ({ status: state.status, items: [], truncated: false, stale: false, reload: vi.fn() }),
}));
vi.mock("@/hooks/useTriageItemNames", () => ({ useTriageItemNames: () => new Map() }));
vi.mock("@/components/appverse/AttentionStrip", () => ({ default: () => null }));
vi.mock("@/components/appverse/TriageTeamOwnersCard", () => ({ default: () => <p>team owners</p> }));
vi.mock("@/components/appverse/StaffAlertRecipientsCard", () => ({ default: () => <p>staff alerts</p> }));

vi.mock("@/components/appverse/OtherAppLinks", () => ({ default: () => null }));

const show = () =>
  render(
    <MemoryRouter>
      <AppverseAdminHome />
    </MemoryRouter>,
  );

describe("AppverseAdminHome", () => {
  beforeEach(() => {
    state.role = "DISPATCH_MANAGER";
    state.status = "ready";
  });

  it("shows three main screens and folds the rest away", () => {
    const { container } = show();
    expect(within(screen.getByRole("navigation", { name: "Main screens" })).getAllByRole("link")).toHaveLength(3);
    const more = container.querySelector("details");
    expect(more).not.toHaveAttribute("open");
    expect(more).toHaveTextContent("More screens");
    expect(screen.queryByTestId("core-triage-queue")).toBeNull();
    expect(screen.queryByText("staff alerts")).toBeNull();
  });

  it("keeps the queue when it could not be read, and settings for an admin", () => {
    state.role = "ADMIN";
    state.status = "read_error";
    const { container } = show();
    expect(screen.getByTestId("core-triage-queue")).toBeInTheDocument();
    expect(container.querySelector("details")).toHaveTextContent("staff alerts");
  });
});
