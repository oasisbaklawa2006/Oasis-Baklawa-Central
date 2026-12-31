import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OtherAppLinks, { AI_STUDIO_URL, TRACE_URL } from "../OtherAppLinks";

const state = vi.hoisted(() => ({ role: "ADMIN", studio: true }));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ role: state.role, user: { id: "u1" } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: () => Promise.resolve({ data: state.studio, error: null }) },
}));

describe("OtherAppLinks", () => {
  beforeEach(() => {
    state.role = "ADMIN";
    state.studio = true;
  });

  it("links an admin with Studio access to both apps", async () => {
    render(<OtherAppLinks />);
    expect(await screen.findByRole("link", { name: "Open AI Studio" })).toHaveAttribute("href", AI_STUDIO_URL);
    expect(screen.getByRole("link", { name: "Open Trace" })).toHaveAttribute("href", TRACE_URL);
  });

  it("hides Studio from a person Core has not approved, and Trace from Finance", async () => {
    state.role = "FINANCE_HEAD";
    state.studio = false;
    const { container } = render(<OtherAppLinks />);
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });
});
