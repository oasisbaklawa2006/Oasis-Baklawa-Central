import { describe, expect, it, vi } from "vitest";
import { describeTriageSource, listTriageTeamOwners, refreshTriageItems, setTriageTeamOwner } from "../opsTriageProducerContract";

const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const client = (data: unknown, error: unknown = null) => ({ rpc: vi.fn().mockResolvedValue({ data, error }) });
const TEAMS = ["CUSTOMER_SERVICE", "FINANCE", "LOGISTICS", "OPERATIONS", "SALES"];
const rows = () => TEAMS.map((team) => ({ team, owner_id: team === "SALES" ? OWNER : null, owner_name: team === "SALES" ? "Asha" : null, set_at: null }));

describe("describeTriageSource", () => {
  it("names and links only the source kinds Core documents", () => {
    expect(describeTriageSource(`order:${OWNER}`)).toEqual({ label: "Order", reference: "AAAAAAAA", to: "/admin/central-pool" });
    expect(describeTriageSource(`wa_case:${OWNER}`)?.label).toBe("WhatsApp case");
    expect(describeTriageSource("finance.cash")).toBeNull();
    expect(describeTriageSource("order:not-an-id")).toBeNull();
    expect(describeTriageSource(`constructor:${OWNER}`)).toBeNull();
  });
});

describe("triage team owners", () => {
  it("returns every team, set or not", async () => {
    const result = await listTriageTeamOwners(client(rows()));
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.value.filter((row) => row.ownerId === null)).toHaveLength(4);
  });

  it("refuses an incomplete or malformed list instead of hiding a team", async () => {
    expect(await listTriageTeamOwners(client(rows().slice(1)))).toEqual({ ok: false, failure: "unknown" });
    expect(await listTriageTeamOwners(client([...rows().slice(1), { team: "SALES", owner_id: 7 }]))).toEqual({ ok: false, failure: "unknown" });
  });

  it("separates a missing function, a refusal and an invalid owner", async () => {
    expect(await listTriageTeamOwners(client(null, { code: "PGRST202", message: "" }))).toEqual({ ok: false, failure: "unavailable" });
    expect(await setTriageTeamOwner(client(null, { code: "42501", message: "TRIAGE_FORBIDDEN" }), "SALES", OWNER)).toEqual({ ok: false, failure: "forbidden" });
    expect(await setTriageTeamOwner(client(null, { code: "22023", message: "TRIAGE_OWNER_INVALID" }), "SALES", OWNER)).toEqual({ ok: false, failure: "invalid" });
  });

  it("sends the chosen team and owner", async () => {
    const c = client(null);
    expect(await setTriageTeamOwner(c, "SALES", OWNER)).toEqual({ ok: true, value: null });
    expect(c.rpc).toHaveBeenCalledWith("set_ops_triage_team_owner_v1", { p_team: "SALES", p_owner_id: OWNER });
  });
});

describe("refreshTriageItems", () => {
  it("reads Core's counts, including records nobody owns", async () => {
    const c = client({ opened: 3, reopened: 1, updated: 0, resolved: 2, older_not_opened: 9, unowned: { SALES: 4, OPERATIONS: 1 } });
    expect(await refreshTriageItems(c)).toEqual({ ok: true, value: { opened: 4, resolved: 2, olderNotOpened: 9, unowned: 5 } });
  });
  it("does not report success on a malformed answer", async () => {
    expect(await refreshTriageItems(client({ opened: "3" }))).toEqual({ ok: false, failure: "unknown" });
    for (const unowned of [3, [4], null, { SALES: "4" }]) {
      const answer = { opened: 0, reopened: 0, resolved: 0, older_not_opened: 0, unowned };
      expect(await refreshTriageItems(client(answer))).toEqual({ ok: false, failure: "unknown" });
    }
    expect(await refreshTriageItems(client(null))).toEqual({ ok: false, failure: "unknown" });
  });
});
