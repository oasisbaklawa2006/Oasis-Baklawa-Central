import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { defaultCoreRpcClient, type CoreRpcClient } from "@/lib/core-contracts/coreRpc";
import {
  listTriageTeamOwners,
  refreshTriageItems,
  setTriageTeamOwner,
  type TriageProducerFailure,
  type TriageTeam,
  type TriageTeamOwner,
} from "@/lib/core-contracts/opsTriageProducerContract";

interface StaffOption {
  id: string;
  name: string;
}

const TEAM_LABELS: Record<TriageTeam, string> = {
  CUSTOMER_SERVICE: "Customer service",
  FINANCE: "Finance",
  LOGISTICS: "Logistics",
  OPERATIONS: "Operations",
  SALES: "Sales",
};

const READ_FAILURE: Record<TriageProducerFailure, string> = {
  unavailable: "Team owners are not available in this environment yet.",
  forbidden: "Only an admin can set team owners.",
  invalid: "Team owners could not be read. Reload to retry.",
  unknown: "Team owners could not be read. Reload to retry.",
};

const NOT_STAFF = /buyer|customer|client|pending|tv_display|system_service|catalogue_contributor/i;

/** Core refuses anyone who is not active staff, so this list only narrows the choice. */
async function loadActiveStaff(): Promise<StaffOption[]> {
  const { data, error } = await supabase
    .from("users")
    .select("id, full_name, name, role")
    .eq("is_active", true)
    .is("deleted_at", null)
    .order("full_name");
  if (error) throw new Error(error.message);
  return data.filter((row) => row.role && !NOT_STAFF.test(row.role)).map((row) => ({ id: row.id, name: `${row.full_name || row.name || row.id.slice(0, 8)} (${row.role})` }));
}

const CORE_CLIENT = defaultCoreRpcClient();

interface Props {
  client?: CoreRpcClient;
  loadStaff?: () => Promise<StaffOption[]>;
}

/** Admins choose who receives each team's triage items when the record itself names nobody, and can refresh the queue. */
export default function TriageTeamOwnersCard({ client = CORE_CLIENT, loadStaff = loadActiveStaff }: Props) {
  const [owners, setOwners] = useState<TriageTeamOwner[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [readFailure, setReadFailure] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    const result = await listTriageTeamOwners(client);
    if (result.ok === false) {
      setReadFailure(READ_FAILURE[result.failure]);
      return;
    }
    setReadFailure(null);
    setOwners(result.value);
  }, [client]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    loadStaff().then(setStaff, () => {
      setWriteError("The staff list could not be read. Reload to retry.");
    });
  }, [loadStaff]);

  const save = async (team: TriageTeam, ownerId: string, label: string) => {
    setBusy(true);
    setWriteError(null);
    const result = await setTriageTeamOwner(client, team, ownerId);
    if (result.ok === false) {
      setWriteError(
        result.failure === "invalid"
          ? `${label} was not saved: that person is not active staff.`
          : `${label} was not saved. Try again.`,
      );
    }
    await reload();
    setBusy(false);
  };

  const refresh = async () => {
    setBusy(true);
    setWriteError(null);
    setSummary(null);
    const result = await refreshTriageItems(client);
    if (result.ok === false) {
      setWriteError("The queue was not refreshed. Try again.");
    } else {
      const { opened, resolved, unowned, olderNotOpened } = result.value;
      setSummary(
        `${opened} opened, ${resolved} resolved. ${unowned} have no owner and ${olderNotOpened} are too old to open automatically.`,
      );
    }
    setBusy(false);
  };

  return (
    <section className="rounded-2xl border border-border/80 bg-background p-4" aria-labelledby="triage-team-owners-heading">
      <h2 id="triage-team-owners-heading" className="text-sm font-semibold">
        Triage team owners
      </h2>
      {readFailure ? (
        <p role="status" className="mt-1 text-xs text-muted-foreground">
          {readFailure}
        </p>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted-foreground">
            Late or escalated work goes to the person named on the record, otherwise to the team owner here.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {owners.map((row) => (
              <label key={row.team} className="text-xs font-medium">
                {TEAM_LABELS[row.team]}
                <select
                  className="mt-1 block min-h-10 w-full rounded-xl border border-border bg-background px-2 text-xs font-normal"
                  value={row.ownerId ?? ""}
                  disabled={busy}
                  onChange={(event) => void save(row.team, event.target.value, TEAM_LABELS[row.team])}
                >
                  <option value="" disabled>
                    No owner
                  </option>
                  {row.ownerId && !staff.some((person) => person.id === row.ownerId) && (
                    <option value={row.ownerId}>{row.ownerName ?? "Current owner"}</option>
                  )}
                  {staff.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <button
            type="button"
            className="mt-3 inline-flex min-h-10 items-center rounded-xl border border-border px-4 text-xs font-semibold hover:bg-muted disabled:opacity-50"
            disabled={busy}
            onClick={() => void refresh()}
          >
            Refresh queue
          </button>
          {summary && (
            <p role="status" className="mt-2 text-xs text-muted-foreground">
              {summary}
            </p>
          )}
        </>
      )}
      {writeError && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {writeError}
        </p>
      )}
    </section>
  );
}
