import { callCoreRpc, errorHas, isRpcUnavailable, isUuid, type CoreRpcClient, type CoreRpcError } from "./coreRpc";

/**
 * Core migration 20261223220000 (ops triage producer).
 * Source keys are "<kind>:<record id>" for the kinds below. Any other key stays opaque and is shown as given.
 * Team owners and the refresh are for ADMIN and SUPER_ADMIN; Core decides.
 */
export const TRIAGE_TEAMS = ["CUSTOMER_SERVICE", "FINANCE", "LOGISTICS", "OPERATIONS", "SALES"] as const;
/** Core lists ADMIN, the owner of escalated records, from migration 20261231110000. */
const OWNER_BOXES = [...TRIAGE_TEAMS, "ADMIN"] as const;
export type TriageTeam = (typeof OWNER_BOXES)[number];

const SOURCES = new Map<string, { label: string; to: string }>([
  ["wa_case", { label: "WhatsApp case", to: "/admin/whatsapp" }],
  ["order", { label: "Order", to: "/admin/central-pool" }],
  ["support_ticket", { label: "Support ticket", to: "/admin/support" }],
  ["dispatch_exception", { label: "Dispatch exception", to: "/admin/dispatch-readiness" }],
  ["wa_reconciliation", { label: "WhatsApp exception", to: "/admin/whatsapp" }],
  ["sales_escalation", { label: "Sales escalation", to: "/admin/sales-hub" }],
  ["production_issue", { label: "Production issue", to: "/admin/production" }],
]);

export interface TriageSource {
  label: string;
  /** First eight characters of the record id, as shown elsewhere in Central. */
  reference: string;
  to: string;
}

export function describeTriageSource(sourceKey: string): TriageSource | null {
  const [kind, id, ...rest] = sourceKey.split(":");
  const source = SOURCES.get(kind);
  if (!source || !isUuid(id) || rest.length > 0) return null;
  return { ...source, reference: id.slice(0, 8).toUpperCase() };
}

export interface TriageTeamOwner {
  team: TriageTeam;
  ownerId: string | null;
  ownerName: string | null;
}

export interface TriageRefreshSummary {
  opened: number;
  resolved: number;
  /** Late for longer than Core's lookback: counted, not opened. */
  olderNotOpened: number;
  /** Records that need attention but have no owner. */
  unowned: number;
}

export type TriageProducerFailure = "unavailable" | "forbidden" | "invalid" | "unknown";
export type TriageProducerResult<T> = { ok: true; value: T } | { ok: false; failure: TriageProducerFailure };

function classify(error: CoreRpcError): TriageProducerFailure {
  if (isRpcUnavailable(error)) return "unavailable";
  if (errorHas(error, "TRIAGE_FORBIDDEN", "42501")) return "forbidden";
  if (errorHas(error, "TRIAGE_OWNER_INVALID", "22023")) return "invalid";
  return "unknown";
}

function parseOwner(raw: unknown): TriageTeamOwner | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const team = OWNER_BOXES.find((candidate) => candidate === row.team);
  const ownerId = isUuid(row.owner_id) ? row.owner_id : null;
  if (!team || (row.owner_id !== null && ownerId === null)) return null;
  return { team, ownerId, ownerName: typeof row.owner_name === "string" ? row.owner_name : null };
}

export async function listTriageTeamOwners(client: CoreRpcClient): Promise<TriageProducerResult<TriageTeamOwner[]>> {
  const { data, error } = await callCoreRpc(client, "list_ops_triage_team_owners_v1");
  if (error) return { ok: false, failure: classify(error) };
  const owners = Array.isArray(data) ? data.map(parseOwner).filter((row) => row !== null) : [];
  // Every team must be present once: a missing row would hide a team that has no owner.
  if (!Array.isArray(data) || owners.length !== data.length || !TRIAGE_TEAMS.every((team) => owners.filter((row) => row.team === team).length === 1) || owners.filter((row) => row.team === "ADMIN").length > 1) {
    return { ok: false, failure: "unknown" };
  }
  return { ok: true, value: owners };
}

export async function setTriageTeamOwner(client: CoreRpcClient, team: TriageTeam, ownerId: string): Promise<TriageProducerResult<null>> {
  const { error } = await callCoreRpc(client, "set_ops_triage_team_owner_v1", { p_team: team, p_owner_id: ownerId });
  return error ? { ok: false, failure: classify(error) } : { ok: true, value: null };
}

const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

export async function refreshTriageItems(client: CoreRpcClient): Promise<TriageProducerResult<TriageRefreshSummary>> {
  const { data, error } = await callCoreRpc(client, "refresh_ops_triage_items_v1");
  if (error) return { ok: false, failure: classify(error) };
  const row = (data ?? {}) as Record<string, unknown>;
  const { opened, reopened, resolved, older_not_opened: older } = row;
  if (typeof row.unowned !== "object" || row.unowned === null || Array.isArray(row.unowned)) {
    return { ok: false, failure: "unknown" };
  }
  const unowned = Object.values(row.unowned as Record<string, unknown>);
  if (!isCount(opened) || !isCount(reopened) || !isCount(resolved) || !isCount(older) || !unowned.every(isCount)) {
    return { ok: false, failure: "unknown" };
  }
  return {
    ok: true,
    value: { opened: opened + reopened, resolved, olderNotOpened: older, unowned: unowned.reduce((sum, n) => sum + n, 0) },
  };
}
