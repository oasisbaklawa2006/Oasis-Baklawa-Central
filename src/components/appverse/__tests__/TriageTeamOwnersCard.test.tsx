import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TriageTeamOwnersCard from "../TriageTeamOwnersCard";

const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TEAMS = ["CUSTOMER_SERVICE", "FINANCE", "LOGISTICS", "OPERATIONS", "SALES"];
const loadStaff = () => Promise.resolve([{ id: OWNER, name: "Asha" }]);

function client(over: Record<string, { data: unknown; error: unknown }> = {}) {
  const overrides = new Map(Object.entries(over));
  return {
    rpc: vi.fn((name: string) => Promise.resolve(overrides.get(name) ?? {
      data: name === "list_ops_triage_team_owners_v1" ? TEAMS.map((team) => ({ team, owner_id: null, owner_name: null })) : null,
      error: null,
    })),
  } as never;
}

describe("TriageTeamOwnersCard", () => {
  it("says when Core does not have the function yet", async () => {
    render(<TriageTeamOwnersCard client={client({ list_ops_triage_team_owners_v1: { data: null, error: { code: "PGRST202", message: "" } } })} loadStaff={loadStaff} />);
    expect(await screen.findByText(/not available in this environment yet/i)).toBeInTheDocument();
  });

  it("saves an owner and re-reads the list from Core", async () => {
    const c = client();
    render(<TriageTeamOwnersCard client={c} loadStaff={loadStaff} />);
    fireEvent.change(await screen.findByLabelText("Sales"), { target: { value: OWNER } });
    await waitFor(() => {
      expect((c as { rpc: ReturnType<typeof vi.fn> }).rpc).toHaveBeenCalledWith("set_ops_triage_team_owner_v1", { p_team: "SALES", p_owner_id: OWNER });
    });
    await waitFor(() => {
      expect((c as { rpc: ReturnType<typeof vi.fn> }).rpc.mock.calls.filter(([n]) => n === "list_ops_triage_team_owners_v1")).toHaveLength(2);
    });
  });

  it("reports a failed save and a refresh that leaves records without an owner", async () => {
    render(<TriageTeamOwnersCard client={client({
      set_ops_triage_team_owner_v1: { data: null, error: { code: "22023", message: "TRIAGE_OWNER_INVALID" } },
      refresh_ops_triage_items_v1: { data: { opened: 2, reopened: 0, updated: 0, resolved: 1, older_not_opened: 6, unowned: { SALES: 3 } }, error: null },
    })} loadStaff={loadStaff} />);
    fireEvent.change(await screen.findByLabelText("Sales"), { target: { value: OWNER } });
    expect(await screen.findByRole("alert")).toHaveTextContent("not saved");
    fireEvent.click(screen.getByRole("button", { name: "Refresh queue" }));
    expect(await screen.findByText(/2 new, 1 finished/)).toHaveTextContent("3 have no owner");
  });

  it("shows the admin box once Core lists it", async () => {
    const rows = [...TEAMS, "ADMIN"].map((team) => ({ team, owner_id: null, owner_name: null }));
    const c = client({ list_ops_triage_team_owners_v1: { data: rows, error: null } });
    render(<TriageTeamOwnersCard client={c} loadStaff={loadStaff} />);
    fireEvent.change(await screen.findByLabelText("Admin (escalated)"), { target: { value: OWNER } });
    await waitFor(() => {
      expect((c as { rpc: ReturnType<typeof vi.fn> }).rpc).toHaveBeenCalledWith("set_ops_triage_team_owner_v1", { p_team: "ADMIN", p_owner_id: OWNER });
    });
  });

  it("works against a Core that has no admin box yet", async () => {
    render(<TriageTeamOwnersCard client={client()} loadStaff={loadStaff} />);
    expect(await screen.findByLabelText("Sales")).toBeInTheDocument();
    expect(screen.queryByLabelText("Admin (escalated)")).not.toBeInTheDocument();
  });
});
