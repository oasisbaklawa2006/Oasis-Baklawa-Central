import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchWhatsAppOwnershipSupervisor, fetchWhatsAppStaffDirectory } from "@/lib/wa-governance/caseDecisionDesk";
import { utcIso } from "@/lib/wa-governance/utcTimestamp";
import type { Message } from "../operatorInboxTypes";
import { isHardFailedOperatorReply } from "../operatorInboxUtils";
import { applyWorkQueueFilters, buildQueueItems, countByView, DEFAULT_WORK_QUEUE_FILTERS } from "./workQueueModel";
import type { WorkQueueItem } from "./workQueueModel";
import type { WorkQueueContact, WorkQueueReplyState, WorkQueueStaff, WorkQueueTaskRow } from "./workQueueModel";

/**
 * Read side of the work queue. Everything here is a plain SELECT through RLS
 * (wa.intake.read) plus the read-only staff directory RPC; writes live in caseDecisionDesk.ts.
 */

const ACTIVE_LIMIT = 500;
const COMPLETED_LIMIT = 100;
const ID_CHUNK = 100;

const TASK_COLUMNS =
  "id,case_id,department,assigned_user_id,task_type,instructions,status,due_at,created_at,completed_at," +
  "whatsapp_communication_cases!inner(id,packet_id,company_id,case_type,status,accountable_team,next_action,next_action_due_at)";

type Row = Record<string, unknown>;
type QueryResult = PromiseLike<{ data: unknown; error: { message?: string } | null }>;
type InFilter = QueryResult & {
  in: (column: string, values: readonly string[]) => InFilter;
  order: (column: string, options?: { ascending?: boolean }) => {
    limit: (count: number) => QueryResult;
    range: (from: number, to: number) => QueryResult;
  };
};
type UntypedClient = {
  from: (table: string) => {
    select: (columns: string) => {
      in: (column: string, values: readonly string[]) => InFilter;
      eq: (column: string, value: string) => {
        order: (column: string, options?: { ascending?: boolean }) => { limit: (count: number) => QueryResult };
      };
    };
  };
};

function untyped(client: SupabaseClient): UntypedClient {
  // Generated database types lag the case-programme tables; the shapes are validated below.
  return client as unknown as UntypedClient;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function parseTask(row: Row): WorkQueueTaskRow | null {
  const id = str(row.id);
  const caseId = str(row.case_id);
  const rawCase = row.whatsapp_communication_cases;
  const caseObject = (Array.isArray(rawCase) ? rawCase[0] : rawCase) as Row | null | undefined;
  if (!id || !caseId || !caseObject || typeof caseObject !== "object") return null;
  const packetId = str(caseObject.packet_id);
  const caseRowId = str(caseObject.id);
  if (!packetId || !caseRowId) return null;
  return {
    id,
    case_id: caseId,
    department: str(row.department) ?? "",
    assigned_user_id: str(row.assigned_user_id),
    task_type: str(row.task_type) ?? "",
    instructions: str(row.instructions) ?? "",
    status: str(row.status) ?? "",
    due_at: str(row.due_at),
    created_at: str(row.created_at),
    completed_at: str(row.completed_at),
    whatsapp_communication_cases: {
      id: caseRowId,
      packet_id: packetId,
      company_id: str(caseObject.company_id),
      case_type: str(caseObject.case_type) ?? "UNCLASSIFIED",
      status: str(caseObject.status) ?? "OPEN",
      accountable_team: str(caseObject.accountable_team),
      next_action: str(caseObject.next_action),
      next_action_due_at: str(caseObject.next_action_due_at),
    },
  };
}

function chunk<T>(values: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < values.length; index += size) out.push(values.slice(index, index + size));
  return out;
}

async function fetchContacts(client: SupabaseClient, packetIds: readonly string[]): Promise<WorkQueueContact[]> {
  const db = untyped(client);
  const packetToContact = new Map<string, string>();
  for (const ids of chunk(packetIds, ID_CHUNK)) {
    const { data, error } = await (db
      .from("whatsapp_message_packets")
      .select("id,contact_id")
      .in("id", ids) as unknown as QueryResult);
    if (error) throw new Error(error.message || "WORK_QUEUE_PACKETS_FAILED");
    for (const row of (data as Row[] | null) ?? []) {
      const id = str(row.id);
      const contactId = str(row.contact_id);
      if (id && contactId) packetToContact.set(id, contactId);
    }
  }
  const contactById = new Map<string, { name: string | null; phone: string | null }>();
  for (const ids of chunk([...new Set(packetToContact.values())], ID_CHUNK)) {
    const { data, error } = await (db
      .from("whatsapp_contacts")
      .select("id,customer_name,phone_number")
      .in("id", ids) as unknown as QueryResult);
    if (error) throw new Error(error.message || "WORK_QUEUE_CONTACTS_FAILED");
    for (const row of (data as Row[] | null) ?? []) {
      const id = str(row.id);
      if (id) contactById.set(id, { name: str(row.customer_name), phone: str(row.phone_number) });
    }
  }
  return [...packetToContact.entries()].map(([packetId, contactId]) => ({
    packetId,
    customerName: contactById.get(contactId)?.name ?? null,
    phoneNumber: contactById.get(contactId)?.phone ?? null,
  }));
}

const REPLY_PACKET_CHUNK = 55;
const REPLY_PAGE_SIZE = 900;
const REPLY_MAX_PAGES = 3;
const REPLY_PARALLEL_CHUNKS = 3;
const REPLY_SENT_STATUSES = ["QUEUED", "SENDING", "FAILED_RETRYABLE", "ACCEPTANCE_UNKNOWN", "ACCEPTED", "DELIVERED", "READ"];

/**
 * Newest-first read of messages to decide, per packet, whether the customer is waiting for a reply.
 * A packet is only reported when its newest delivered message was actually seen. `complete` is false when
 * any read failed or was cut short, so callers that must not show a wrong number (the nav badge) can bail
 * out, while the queue itself falls back to the case status for packets that were not reported.
 * A hard-failed operator reply never reached the customer, so it is ignored.
 */
export async function readReplyStates(
  client: SupabaseClient,
  packetIds: readonly string[],
): Promise<{ states: Map<string, WorkQueueReplyState>; complete: boolean }> {
  const pending = [...chunk(packetIds, REPLY_PACKET_CHUNK)];
  const states = new Map<string, WorkQueueReplyState>();
  let complete = true;
  // Bounded parallelism: a few chunks in flight at once instead of one after another.
  const worker = async () => {
    for (let ids = pending.shift(); ids; ids = pending.shift()) {
      const part = await readReplyStatesForChunk(client, ids);
      if (!part.complete) complete = false;
      for (const [packetId, state] of part.states) states.set(packetId, state);
    }
  };
  await Promise.all(Array.from({ length: Math.min(REPLY_PARALLEL_CHUNKS, pending.length) }, worker));
  return { states, complete };
}

async function readReplyStatesForChunk(
  client: SupabaseClient,
  ids: readonly string[],
): Promise<{ states: Map<string, WorkQueueReplyState>; complete: boolean }> {
  const db = untyped(client);
  const states = new Map<string, WorkQueueReplyState>();
  let complete = true;
  const wanted = new Set(ids);
  const lastInbound = new Map<string, { at: string | null; content: string | null }>();
  try {
    let reachedEnd = false;
    for (let page = 0; page < REPLY_MAX_PAGES && !reachedEnd; page += 1) {
      const from = page * REPLY_PAGE_SIZE;
      const { data, error } = await (db
        .from("whatsapp_messages")
        .select("packet_id,direction,content,created_at,status,provider")
        .in("packet_id", ids)
        .order("created_at", { ascending: false })
        .range(from, from + REPLY_PAGE_SIZE - 1) as unknown as QueryResult);
      if (error) {
        complete = false;
        break;
      }
      const rows = (data as Row[] | null) ?? [];
      for (const row of rows) {
        const packetId = str(row.packet_id);
        if (!packetId || !wanted.has(packetId)) continue;
        const direction = str(row.direction);
        if (isHardFailedOperatorReply(asMessage(row, direction))) continue;
        if (!states.has(packetId)) {
          // Newest delivered message: inbound means nobody has replied since the customer wrote.
          states.set(packetId, {
            unanswered: direction === "inbound",
            lastInboundAt: direction === "inbound" ? utcIso(str(row.created_at)) : null,
            lastInboundSnippet: direction === "inbound" ? str(row.content) : null,
          });
        }
        if (direction === "inbound" && !lastInbound.has(packetId)) {
          lastInbound.set(packetId, { at: utcIso(str(row.created_at)), content: str(row.content) });
        }
      }
      if (rows.length < REPLY_PAGE_SIZE) reachedEnd = true;
      else if (page === REPLY_MAX_PAGES - 1) complete = false; // more history than we are willing to page
    }
  } catch {
    complete = false;
  }
  // Replies live in the reply outbox, not in whatsapp_messages: only a person's reply that went out or is
  // still on its way answers the customer.
  try {
    const waiting = [...states].filter(([, state]) => state.unanswered).map(([packetId]) => packetId);
    for (let page = 0; waiting.length > 0 && page < REPLY_MAX_PAGES; page += 1) {
      const from = page * REPLY_PAGE_SIZE;
      const { data, error } = await (db
        .from("whatsapp_operator_reply_outbox")
        .select("packet_id,created_at")
        .in("packet_id", waiting)
        .in("message_origin", ["STAFF"])
        .in("status", REPLY_SENT_STATUSES)
        .order("created_at", { ascending: false })
        .range(from, from + REPLY_PAGE_SIZE - 1) as unknown as QueryResult);
      if (error) {
        complete = false;
        break;
      }
      const rows = (data as Row[] | null) ?? [];
      for (const row of rows) {
        const packetId = str(row.packet_id);
        const state = packetId ? states.get(packetId) : undefined;
        if (!packetId || !state?.unanswered) continue;
        const repliedAt = Date.parse(str(row.created_at) ?? "");
        if (repliedAt > Date.parse(state.lastInboundAt ?? "")) states.set(packetId, { ...state, unanswered: false });
      }
      if (rows.length < REPLY_PAGE_SIZE) break;
      if (page === REPLY_MAX_PAGES - 1) complete = false;
    }
  } catch {
    complete = false;
  }
  for (const [packetId, state] of states) {
    if (state.unanswered) continue;
    const inbound = lastInbound.get(packetId);
    states.set(packetId, { ...state, lastInboundAt: inbound?.at ?? null, lastInboundSnippet: inbound?.content ?? null });
  }
  return { states, complete };
}

/** Queue view: unreported packets simply fall back to the case status. */
export async function fetchReplyStates(
  client: SupabaseClient,
  packetIds: readonly string[],
): Promise<Map<string, WorkQueueReplyState>> {
  return (await readReplyStates(client, packetIds)).states;
}

function asMessage(row: Row, direction: string | null): Message {
  return {
    id: "",
    content: null,
    message_type: "",
    direction: direction === "outbound" ? "outbound" : "inbound",
    created_at: null,
    packet_sequence: null,
    status: str(row.status),
    provider: str(row.provider),
  };
}

/**
 * Live "Needs Action" count for the primary navigation badge. Same classification as the work queue
 * (it reuses buildQueueItems), but skips names, staff and supervisor lookups. Returns null when unreadable
 * so the badge hides instead of showing a wrong number.
 */
export function fetchNeedsActionCount(client: SupabaseClient, meUserId: string | null): Promise<number | null> {
  return loadNeedsActionCount(client, meUserId).catch(() => null);
}

export type NeedsActionFeedResult =
  | { ok: true; items: WorkQueueItem[]; truncated: boolean }
  | { ok: false; reason: string };

/**
 * Bounded Needs Action rows for home / triage surfaces. Fails closed when the
 * active task read is capped or reply classification is incomplete.
 */
export async function fetchNeedsActionFeedItems(
  client: SupabaseClient,
  meUserId: string | null,
): Promise<NeedsActionFeedResult> {
  const taskRead = await Promise.resolve(
    untyped(client)
      .from("whatsapp_case_department_tasks")
      .select(TASK_COLUMNS)
      .in("status", ["OPEN", "IN_PROGRESS", "BLOCKED"])
      .order("due_at", { ascending: true })
      .limit(ACTIVE_LIMIT) as unknown as QueryResult,
  ).catch(() => ({
    data: null,
    error: { message: "WORK_QUEUE_TASKS_FAILED" },
  }));
  if (taskRead.error) return { ok: false, reason: "WhatsApp work queue could not be read." };
  const rows = (taskRead.data as Row[] | null) ?? [];
  if (rows.length >= ACTIVE_LIMIT) {
    return {
      ok: false,
      reason: "WhatsApp queue is too large to summarize on the home screen. Open the WhatsApp inbox for the full list.",
    };
  }
  const tasks = rows.map(parseTask).filter((task): task is WorkQueueTaskRow => task !== null);
  const packetIds = [...new Set(tasks.map((task) => task.whatsapp_communication_cases?.packet_id).filter((id): id is string => Boolean(id)))];
  const companyIds = tasks.map((task) => task.whatsapp_communication_cases?.company_id).filter((id): id is string => Boolean(id));

  const contactRows = await fetchContacts(client, packetIds).catch(() => null);
  if (!contactRows) return { ok: false, reason: "WhatsApp work queue could not be read." };

  const replyRead = await readReplyStates(client, packetIds).catch(() => ({
    states: new Map<string, WorkQueueReplyState>(),
    complete: false as const,
  }));
  if (!replyRead.complete) {
    return {
      ok: false,
      reason: "WhatsApp reply state could not be read completely. Open the WhatsApp inbox instead of relying on this list.",
    };
  }

  const companyNames = await fetchCompanyNames(client, companyIds).catch(() => new Map<string, string>());
  const staff = await fetchWhatsAppStaffDirectory(client).catch((): WorkQueueStaff[] => []);

  const contacts = contactRows.map((contact) => {
    const reply = replyRead.states.get(contact.packetId);
    return reply ? { ...contact, reply } : contact;
  });
  const built = buildQueueItems({
    tasks,
    contacts,
    companyNames,
    staff,
    meUserId,
    now: Date.now(),
  });
  const items = applyWorkQueueFilters(built, { ...DEFAULT_WORK_QUEUE_FILTERS, view: "needs_action" });
  return { ok: true, items, truncated: false };
}

async function loadNeedsActionCount(client: SupabaseClient, meUserId: string | null): Promise<number | null> {
  const { data, error } = await (untyped(client)
    .from("whatsapp_case_department_tasks")
    .select(TASK_COLUMNS)
    .in("status", ["OPEN", "IN_PROGRESS", "BLOCKED"])
    .order("due_at", { ascending: true })
    .limit(ACTIVE_LIMIT) as unknown as QueryResult);
  if (error) return null;
  const rows = (data as Row[] | null) ?? [];
  // A capped sample could hide actionable work behind earlier-due waiting tasks: unknown, not zero.
  if (rows.length >= ACTIVE_LIMIT) return null;
  const tasks = rows.map(parseTask).filter((task): task is WorkQueueTaskRow => task !== null);
  const packetIds = [...new Set(tasks.map((task) => task.whatsapp_communication_cases?.packet_id).filter((id): id is string => Boolean(id)))];
  const { states: replyStates, complete } = await readReplyStates(client, packetIds);
  // A partial read could leave a waiting-looking task uncounted: unknown, not zero.
  if (!complete) return null;
  const contacts: WorkQueueContact[] = packetIds.map((packetId) => {
    const reply = replyStates.get(packetId);
    return { packetId, customerName: null, phoneNumber: null, ...(reply ? { reply } : {}) };
  });
  const items = buildQueueItems({ tasks, contacts, staff: [], meUserId, now: Date.now() });
  return countByView(items).needs_action;
}

/** Names of the customers already matched to a case. The queue still works, headed by sender, without them. */
async function fetchCompanyNames(client: SupabaseClient, companyIds: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const ids of chunk([...new Set(companyIds)], ID_CHUNK)) {
    const { data, error } = await (untyped(client)
      .from("companies")
      .select("id,business_name")
      .in("id", ids) as unknown as QueryResult);
    if (error) throw new Error(error.message || "WORK_QUEUE_COMPANIES_FAILED");
    for (const row of (data as Row[] | null) ?? []) {
      const id = str(row.id);
      const name = str(row.business_name)?.trim();
      if (id && name) out.set(id, name);
    }
  }
  return out;
}

export type PacketOwnership = { department: string; ownerUserId: string | null };

/**
 * Team and owner for the conversation list, from the open department task of each packet's case.
 * Only open tasks are selected before the limit applies. Packets without an open task are absent from the
 * result. `complete` is false when a chunk hit the row cap, in which case an absent packet may still have an
 * owner, so the caller must not label it "Unassigned".
 */
export async function fetchPacketOwnership(
  client: SupabaseClient,
  packetIds: readonly string[],
): Promise<{ ownership: Map<string, PacketOwnership>; complete: boolean }> {
  const db = untyped(client);
  const out = new Map<string, PacketOwnership>();
  let complete = true;
  for (const ids of chunk(packetIds, ID_CHUNK)) {
    const { data, error } = await (db
      .from("whatsapp_case_department_tasks")
      .select(TASK_COLUMNS)
      .in("status", ["OPEN", "IN_PROGRESS", "BLOCKED"])
      .in("whatsapp_communication_cases.packet_id", ids)
      .order("created_at", { ascending: false })
      .limit(ACTIVE_LIMIT) as unknown as QueryResult);
    if (error) throw new Error(error.message || "PACKET_OWNERSHIP_FAILED");
    const rows = (data as Row[] | null) ?? [];
    // The cap applies to the whole chunk, not per packet: older tasks may have been cut off.
    if (rows.length >= ACTIVE_LIMIT) complete = false;
    for (const row of rows) {
      const task = parseTask(row);
      const packetId = task?.whatsapp_communication_cases?.packet_id;
      if (!task || !packetId) continue;
      if (out.has(packetId)) continue; // newest open task wins
      out.set(packetId, {
        department: (task.department || task.whatsapp_communication_cases?.accountable_team || "").toUpperCase(),
        ownerUserId: task.assigned_user_id,
      });
    }
  }
  return { ownership: out, complete };
}

export type WorkQueueSnapshot = {
  tasks: WorkQueueTaskRow[];
  contacts: WorkQueueContact[];
  /** Matched customer name by company id. */
  companyNames: Map<string, string>;
  staff: WorkQueueStaff[];
  /** Ownership supervisor (assign / reassign / take over). False when the backend is not released yet. */
  isSupervisor: boolean;
  truncated: boolean;
};

export async function fetchWorkQueueSnapshot(client: SupabaseClient): Promise<WorkQueueSnapshot> {
  const db = untyped(client);
  const [active, completed, staff, isSupervisor] = await Promise.all([
    db
      .from("whatsapp_case_department_tasks")
      .select(TASK_COLUMNS)
      .in("status", ["OPEN", "IN_PROGRESS", "BLOCKED"])
      .order("due_at", { ascending: true })
      .limit(ACTIVE_LIMIT) as unknown as QueryResult,
    db
      .from("whatsapp_case_department_tasks")
      .select(TASK_COLUMNS)
      .eq("status", "COMPLETED")
      .order("completed_at", { ascending: false })
      .limit(COMPLETED_LIMIT) as unknown as QueryResult,
    // The directory only names owners and feeds the assign picker; the queue still works without it.
    fetchWhatsAppStaffDirectory(client).catch((): WorkQueueStaff[] => []),
    fetchWhatsAppOwnershipSupervisor(client).catch(() => false),
  ]);
  if (active.error) throw new Error(active.error.message || "WORK_QUEUE_TASKS_FAILED");
  if (completed.error) throw new Error(completed.error.message || "WORK_QUEUE_COMPLETED_FAILED");

  const activeRows = (active.data as Row[] | null) ?? [];
  const tasks = [...activeRows, ...(((completed.data as Row[] | null) ?? []))]
    .map(parseTask)
    .filter((task): task is WorkQueueTaskRow => task !== null);
  const packetIds = [...new Set(tasks.map((task) => task.whatsapp_communication_cases?.packet_id).filter((id): id is string => Boolean(id)))];
  const companyIds = tasks.map((task) => task.whatsapp_communication_cases?.company_id).filter((id): id is string => Boolean(id));
  const [contactRows, replyStates, companyNames] = await Promise.all([
    fetchContacts(client, packetIds),
    fetchReplyStates(client, packetIds).catch(() => new Map<string, WorkQueueReplyState>()),
    fetchCompanyNames(client, companyIds).catch(() => new Map<string, string>()),
  ]);
  const contacts = contactRows.map((contact) => {
    const reply = replyStates.get(contact.packetId);
    return reply ? { ...contact, reply } : contact;
  });
  return { tasks, contacts, companyNames, staff, isSupervisor, truncated: activeRows.length >= ACTIVE_LIMIT };
}
