import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchWhatsAppOwnershipSupervisor, fetchWhatsAppStaffDirectory } from "@/lib/wa-governance/caseDecisionDesk";
import { buildQueueItems, countByView } from "./workQueueModel";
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
type UntypedClient = {
  from: (table: string) => {
    select: (columns: string) => {
      in: (column: string, values: readonly string[]) => QueryResult & {
        order: (column: string, options?: { ascending?: boolean }) => {
          limit: (count: number) => QueryResult;
          range: (from: number, to: number) => QueryResult;
        };
      };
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

/**
 * Newest-first read of messages to decide, per packet, whether the customer is waiting for a reply.
 * A packet is only reported when its newest message was actually seen; a failed or truncated read leaves it
 * out, so the queue falls back to the case status instead of guessing.
 */
export async function fetchReplyStates(
  client: SupabaseClient,
  packetIds: readonly string[],
): Promise<Map<string, WorkQueueReplyState>> {
  const chunks = chunk(packetIds, REPLY_PACKET_CHUNK);
  const results: Map<string, WorkQueueReplyState>[] = new Array(chunks.length);
  let next = 0;
  // Bounded parallelism: a few chunks in flight at once instead of one after another.
  const worker = async () => {
    for (let index = next++; index < chunks.length; index = next++) {
      results[index] = await fetchReplyStatesForChunk(client, chunks[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(REPLY_PARALLEL_CHUNKS, chunks.length) }, worker));
  const states = new Map<string, WorkQueueReplyState>();
  for (const part of results) for (const [packetId, state] of part) states.set(packetId, state);
  return states;
}

async function fetchReplyStatesForChunk(
  client: SupabaseClient,
  ids: readonly string[],
): Promise<Map<string, WorkQueueReplyState>> {
  const db = untyped(client);
  const states = new Map<string, WorkQueueReplyState>();
  const wanted = new Set(ids);
  const lastInbound = new Map<string, { at: string | null; content: string | null }>();
  try {
    for (let page = 0; page < REPLY_MAX_PAGES; page += 1) {
      const from = page * REPLY_PAGE_SIZE;
      const { data, error } = await (db
        .from("whatsapp_messages")
        .select("packet_id,direction,content,created_at")
        .in("packet_id", ids)
        .order("created_at", { ascending: false })
        .range(from, from + REPLY_PAGE_SIZE - 1) as unknown as QueryResult);
      if (error) break;
      const rows = (data as Row[] | null) ?? [];
      for (const row of rows) {
        const packetId = str(row.packet_id);
        if (!packetId || !wanted.has(packetId)) continue;
        const direction = str(row.direction);
        if (!states.has(packetId)) {
          // Newest message overall: inbound means nobody has replied since the customer wrote.
          states.set(packetId, {
            unanswered: direction === "inbound",
            lastInboundAt: direction === "inbound" ? str(row.created_at) : null,
            lastInboundSnippet: direction === "inbound" ? str(row.content) : null,
          });
        }
        if (direction === "inbound" && !lastInbound.has(packetId)) {
          lastInbound.set(packetId, { at: str(row.created_at), content: str(row.content) });
        }
      }
      if (rows.length < REPLY_PAGE_SIZE) break;
    }
  } catch {
    // Non-fatal: classification falls back to case status for this chunk.
  }
  for (const [packetId, state] of states) {
    if (state.unanswered) continue;
    const inbound = lastInbound.get(packetId);
    states.set(packetId, { ...state, lastInboundAt: inbound?.at ?? null, lastInboundSnippet: inbound?.content ?? null });
  }
  return states;
}

/**
 * Live "Needs Action" count for the primary navigation badge. Same classification as the work queue
 * (it reuses buildQueueItems), but skips names, staff and supervisor lookups. Returns null when unreadable
 * so the badge hides instead of showing a wrong number.
 */
export function fetchNeedsActionCount(client: SupabaseClient, meUserId: string | null): Promise<number | null> {
  return loadNeedsActionCount(client, meUserId).catch(() => null);
}

async function loadNeedsActionCount(client: SupabaseClient, meUserId: string | null): Promise<number | null> {
  const { data, error } = await (untyped(client)
    .from("whatsapp_case_department_tasks")
    .select(TASK_COLUMNS)
    .in("status", ["OPEN", "IN_PROGRESS", "BLOCKED"])
    .order("due_at", { ascending: true })
    .limit(ACTIVE_LIMIT) as unknown as QueryResult);
  if (error) return null;
  const tasks = ((data as Row[] | null) ?? []).map(parseTask).filter((task): task is WorkQueueTaskRow => task !== null);
  const packetIds = [...new Set(tasks.map((task) => task.whatsapp_communication_cases?.packet_id).filter((id): id is string => Boolean(id)))];
  const replyStates = await fetchReplyStates(client, packetIds);
  const contacts: WorkQueueContact[] = packetIds.map((packetId) => {
    const reply = replyStates.get(packetId);
    return { packetId, customerName: null, phoneNumber: null, ...(reply ? { reply } : {}) };
  });
  const items = buildQueueItems({ tasks, contacts, staff: [], meUserId, now: Date.now() });
  return countByView(items).needs_action;
}

export type PacketOwnership = { department: string; ownerUserId: string | null };

/**
 * Team and owner for the conversation list, from the open department task of each packet's case.
 * Packets without an open task are simply absent, so the list shows "Unassigned" rather than inventing a team.
 */
export async function fetchPacketOwnership(
  client: SupabaseClient,
  packetIds: readonly string[],
): Promise<Map<string, PacketOwnership>> {
  const db = untyped(client);
  const out = new Map<string, PacketOwnership>();
  for (const ids of chunk(packetIds, ID_CHUNK)) {
    const { data, error } = await (db
      .from("whatsapp_case_department_tasks")
      .select(TASK_COLUMNS)
      .in("whatsapp_communication_cases.packet_id", ids)
      .order("created_at", { ascending: false })
      .limit(ACTIVE_LIMIT) as unknown as QueryResult);
    if (error) throw new Error(error.message || "PACKET_OWNERSHIP_FAILED");
    for (const row of (data as Row[] | null) ?? []) {
      const task = parseTask(row);
      const packetId = task?.whatsapp_communication_cases?.packet_id;
      if (!task || !packetId) continue;
      if (task.status !== "OPEN" && task.status !== "IN_PROGRESS" && task.status !== "BLOCKED") continue;
      if (out.has(packetId)) continue; // newest open task wins
      out.set(packetId, {
        department: (task.department || task.whatsapp_communication_cases?.accountable_team || "").toUpperCase(),
        ownerUserId: task.assigned_user_id,
      });
    }
  }
  return out;
}

export type WorkQueueSnapshot = {
  tasks: WorkQueueTaskRow[];
  contacts: WorkQueueContact[];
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
  const [contactRows, replyStates] = await Promise.all([
    fetchContacts(client, packetIds),
    fetchReplyStates(client, packetIds).catch(() => new Map<string, WorkQueueReplyState>()),
  ]);
  const contacts = contactRows.map((contact) => {
    const reply = replyStates.get(contact.packetId);
    return reply ? { ...contact, reply } : contact;
  });
  return { tasks, contacts, staff, isSupervisor, truncated: activeRows.length >= ACTIVE_LIMIT };
}
