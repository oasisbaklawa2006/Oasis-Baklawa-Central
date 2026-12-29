/**
 * Pure view-model for the WhatsApp work queue (Needs Action / My Tasks / Waiting / Completed).
 * No I/O: everything the screen shows is derived here so it can be tested exhaustively.
 * Authority never lives here; the Core RPCs and RLS remain the only enforcement.
 */

export const WORK_QUEUE_VIEWS = ["needs_action", "my_tasks", "waiting", "completed"] as const;
export type WorkQueueView = (typeof WORK_QUEUE_VIEWS)[number];

export const WORK_QUEUE_VIEW_LABELS: Record<WorkQueueView, string> = {
  needs_action: "Needs Action",
  my_tasks: "My Tasks",
  waiting: "Waiting",
  completed: "Completed",
};

export type WorkQueueUrgency = "overdue" | "due_soon" | "normal";
export type WorkQueueIdentity = "verified" | "unverified";

export type WorkQueueTaskRow = {
  id: string;
  case_id: string;
  department: string;
  assigned_user_id: string | null;
  task_type: string;
  instructions: string;
  status: string;
  due_at: string | null;
  created_at: string | null;
  completed_at: string | null;
  whatsapp_communication_cases: WorkQueueCaseRow | null;
};

export type WorkQueueCaseRow = {
  id: string;
  packet_id: string;
  company_id: string | null;
  case_type: string;
  status: string;
  accountable_team: string | null;
  next_action: string | null;
  next_action_due_at: string | null;
};

/**
 * Whether the customer's latest message in a packet is still waiting for an operator reply.
 * `unanswered` is true only when the newest message is inbound (no outbound after the latest inbound).
 * When the message read fails the whole `reply` field is omitted, so classification falls back to the
 * case/task status and never claims a state it could not read.
 */
export type WorkQueueReplyState = {
  unanswered: boolean;
  lastInboundAt: string | null;
  lastInboundSnippet: string | null;
};

export type WorkQueueContact = {
  packetId: string;
  customerName: string | null;
  phoneNumber: string | null;
  reply?: WorkQueueReplyState;
};
export type WorkQueueStaff = { userId: string; displayName: string; department: string | null };

export type WorkQueueItem = {
  taskId: string;
  caseId: string;
  packetId: string;
  customerLabel: string;
  /** WhatsApp profile name, only when the heading is the matched customer. */
  senderName: string | null;
  phoneNumber: string | null;
  identity: WorkQueueIdentity;
  summary: string;
  caseType: string;
  department: string;
  ownerUserId: string | null;
  ownerLabel: string;
  nextAction: string;
  /** Customer wrote last and nobody has replied yet. Shown as "New message · Needs review". */
  newMessage: boolean;
  /** Plain-English status line for the card ("New message · Needs review", "No reply yet", ...). */
  statusLabel: string;
  lastInboundAt: string | null;
  dueAt: string | null;
  urgency: WorkQueueUrgency;
  taskStatus: string;
  view: WorkQueueView | null;
  completedAt: string | null;
  createdAt: string | null;
};

const DUE_SOON_MS = 4 * 60 * 60 * 1000;
const WAITING_CASE_STATUSES = new Set(["AWAITING_CUSTOMER", "NEEDS_CLARIFICATION"]);
const ACTIVE_TASK_STATUSES = new Set(["OPEN", "IN_PROGRESS"]);
const CLOSED_CASE_STATUSES = new Set(["CLOSED", "CANCELLED"]);

export function humanize(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
}

export function urgencyOf(dueAt: string | null, now: number): WorkQueueUrgency {
  if (!dueAt) return "normal";
  const due = Date.parse(dueAt);
  if (!Number.isFinite(due)) return "normal";
  if (due < now) return "overdue";
  if (due - now <= DUE_SOON_MS) return "due_soon";
  return "normal";
}

export const NEW_MESSAGE_LABEL = "New message · Needs review";
export const NO_REPLY_LABEL = "No reply yet";

/**
 * Which tab a task belongs to; null means it should not be listed at all.
 *
 * `unanswered` (the customer's latest message has no reply after it) overrides the case/task "waiting"
 * statuses: a conversation cannot be "waiting on the customer" while the customer is the one waiting on us.
 * Work owned by the viewer still lands in My Tasks; everything else lands in Needs Action.
 */
export function classifyView(
  task: Pick<WorkQueueTaskRow, "status" | "assigned_user_id">,
  caseRow: Pick<WorkQueueCaseRow, "status"> | null,
  meUserId: string | null,
  unanswered = false,
): WorkQueueView | null {
  if (task.status === "COMPLETED") return "completed";
  if (task.status === "CANCELLED") return null;
  if (caseRow && CLOSED_CASE_STATUSES.has(caseRow.status)) return null;
  if (!ACTIVE_TASK_STATUSES.has(task.status) && task.status !== "BLOCKED") return null;
  if (unanswered) return meUserId && task.assigned_user_id === meUserId ? "my_tasks" : "needs_action";
  if (task.status === "BLOCKED") return "waiting";
  if (caseRow && WAITING_CASE_STATUSES.has(caseRow.status)) return "waiting";
  if (meUserId && task.assigned_user_id === meUserId) return "my_tasks";
  return "needs_action";
}

function oneLine(value: string, max: number): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export function ownerLabelFor(
  ownerUserId: string | null,
  meUserId: string | null,
  staff: ReadonlyMap<string, WorkQueueStaff>,
): string {
  if (!ownerUserId) return "Unassigned";
  if (meUserId && ownerUserId === meUserId) return "You";
  return staff.get(ownerUserId)?.displayName ?? "Another colleague";
}

export function buildQueueItems(input: {
  tasks: readonly WorkQueueTaskRow[];
  contacts: readonly WorkQueueContact[];
  /** Matched customer name by company id. Without it the card is headed by the sender. */
  companyNames?: ReadonlyMap<string, string>;
  staff: readonly WorkQueueStaff[];
  meUserId: string | null;
  now: number;
}): WorkQueueItem[] {
  const contactByPacket = new Map(input.contacts.map((contact) => [contact.packetId, contact]));
  const staffById = new Map(input.staff.map((member) => [member.userId, member]));
  const items: WorkQueueItem[] = [];
  for (const task of input.tasks) {
    const caseRow = task.whatsapp_communication_cases;
    if (!caseRow) continue;
    const contact = contactByPacket.get(caseRow.packet_id);
    const reply = contact?.reply;
    const view = classifyView(task, caseRow, input.meUserId, reply?.unanswered === true);
    if (!view) continue;
    const newMessage = reply?.unanswered === true && view !== "completed";
    const phone = contact?.phoneNumber ?? null;
    const name = contact?.customerName?.trim() || null;
    const company = (caseRow.company_id && input.companyNames?.get(caseRow.company_id)) || null;
    const dueAt = task.due_at ?? caseRow.next_action_due_at;
    items.push({
      taskId: task.id,
      caseId: caseRow.id,
      packetId: caseRow.packet_id,
      customerLabel: company ?? name ?? (phone ? `+${phone.replace(/^\+/, "")}` : "Unknown sender"),
      senderName: company && name && name !== company ? name : null,
      phoneNumber: phone,
      identity: caseRow.company_id ? "verified" : "unverified",
      summary: oneLine(newMessage ? reply.lastInboundSnippet || task.instructions || "" : task.instructions || "", 180),
      caseType: caseRow.case_type,
      department: (task.department || caseRow.accountable_team || "").toUpperCase(),
      ownerUserId: task.assigned_user_id,
      ownerLabel: ownerLabelFor(task.assigned_user_id, input.meUserId, staffById),
      nextAction: oneLine(newMessage ? "Assign or reply" : caseRow.next_action || humanize(task.task_type), 120),
      newMessage,
      statusLabel: view === "completed" ? "Completed" : newMessage ? NEW_MESSAGE_LABEL : humanize(caseRow.status) || "Open",
      lastInboundAt: reply?.lastInboundAt ?? null,
      dueAt,
      urgency: view === "completed" ? "normal" : urgencyOf(dueAt, input.now),
      taskStatus: task.status,
      view,
      completedAt: task.completed_at,
      createdAt: task.created_at,
    });
  }
  return items;
}

export type WorkQueueFilters = {
  view: WorkQueueView;
  search: string;
  department: string;
  urgency: WorkQueueUrgency | "all";
  unverifiedOnly: boolean;
};

export const DEFAULT_WORK_QUEUE_FILTERS: WorkQueueFilters = {
  view: "needs_action",
  search: "",
  department: "all",
  urgency: "all",
  unverifiedOnly: false,
};

const URGENCY_RANK: Record<WorkQueueUrgency, number> = { overdue: 0, due_soon: 1, normal: 2 };

function ts(value: string | null): number {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
}

export function applyWorkQueueFilters(items: readonly WorkQueueItem[], filters: WorkQueueFilters): WorkQueueItem[] {
  const needle = filters.search.trim().toLowerCase();
  const selected = items.filter((item) => {
    if (item.view !== filters.view) return false;
    if (filters.department !== "all" && item.department !== filters.department) return false;
    if (filters.urgency !== "all" && item.urgency !== filters.urgency) return false;
    if (filters.unverifiedOnly && item.identity !== "unverified") return false;
    if (!needle) return true;
    const haystack = [
      item.customerLabel,
      item.senderName ?? "",
      item.phoneNumber ?? "",
      item.summary,
      item.nextAction,
      item.department,
      item.ownerLabel,
      humanize(item.caseType),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });

  if (filters.view === "completed") {
    return selected.sort((a, b) => ts(b.completedAt) - ts(a.completedAt));
  }
  // Most urgent first; unassigned work ahead of owned work; then oldest due date, then oldest created.
  return selected.sort((a, b) => {
    const byUrgency = URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
    if (byUrgency !== 0) return byUrgency;
    const byNew = Number(b.newMessage) - Number(a.newMessage);
    if (byNew !== 0) return byNew;
    const byOwner = Number(a.ownerUserId !== null) - Number(b.ownerUserId !== null);
    if (byOwner !== 0) return byOwner;
    const byDue = ts(a.dueAt) - ts(b.dueAt);
    if (byDue !== 0 && Number.isFinite(byDue)) return byDue;
    return ts(a.createdAt) - ts(b.createdAt);
  });
}

/** One customer's tasks are one row. A task with no phone number stays on its own. */
function customerKey(item: Pick<WorkQueueItem, "phoneNumber" | "packetId">): string {
  return item.phoneNumber?.replace(/\D/g, "") || item.packetId;
}

export type WorkQueueCustomerRow = {
  key: string;
  /** The task with the customer's latest message; its card and buttons lead the row. */
  lead: WorkQueueItem;
  others: WorkQueueItem[];
};

/** Groups an already sorted list, keeping each customer at the position of their most urgent task. */
export function groupByCustomer(items: readonly WorkQueueItem[]): WorkQueueCustomerRow[] {
  const groups = new Map<string, WorkQueueItem[]>();
  for (const item of items) {
    const key = customerKey(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  const inboundAt = (item: WorkQueueItem) => (item.lastInboundAt ? Date.parse(item.lastInboundAt) || 0 : 0);
  return [...groups].map(([key, group]) => {
    const lead = group.reduce((latest, item) => (inboundAt(item) > inboundAt(latest) ? item : latest));
    return { key, lead, others: group.filter((item) => item !== lead) };
  });
}

/** Customers in each tab, matching the number of rows the tab shows. */
export function countByView(items: readonly WorkQueueItem[]): Record<WorkQueueView, number> {
  const count = (view: WorkQueueView) => new Set(items.filter((item) => item.view === view).map(customerKey)).size;
  return { needs_action: count("needs_action"), my_tasks: count("my_tasks"), waiting: count("waiting"), completed: count("completed") };
}

export function departmentsIn(items: readonly WorkQueueItem[]): string[] {
  return [...new Set(items.map((item) => item.department).filter(Boolean))].sort();
}

export type WorkQueueActionKey = "claim" | "assign" | "release" | "complete" | "open";

/** Which buttons a card offers. UI hint only: Core RPCs re-check every permission. */
export function availableActions(
  item: Pick<WorkQueueItem, "view" | "ownerUserId">,
  meUserId: string | null,
  can: { triage: boolean; supervise: boolean },
): WorkQueueActionKey[] {
  const actions: WorkQueueActionKey[] = ["open"];
  if (item.view === "completed" || item.view === null) return actions;
  const mine = Boolean(meUserId) && item.ownerUserId === meUserId;
  if (!item.ownerUserId && can.triage) actions.push("claim");
  if (can.supervise) actions.push("assign");
  if (item.ownerUserId && (mine ? can.triage : can.supervise)) actions.push("release");
  if (mine && can.triage) actions.push("complete");
  return actions;
}

/** Taking a task from, or returning a task held by, somebody else is an override that needs a reason. */
export function needsOverrideReason(item: Pick<WorkQueueItem, "ownerUserId">, meUserId: string | null): boolean {
  return item.ownerUserId !== null && item.ownerUserId !== meUserId;
}

export function ownershipErrorMessage(raw: string): string {
  if (/ownership supervisor/i.test(raw)) return "Only supervisors can assign tasks or take them over from a colleague.";
  if (raw.includes("CASE_TASK_OVERRIDE_REASON_REQUIRED")) return "A reason is required to take a task from its current owner.";
  if (/could not find the function|PGRST202|function .+ does not exist/i.test(raw) && /whatsapp_(claim|assign|release)_case_task/i.test(raw)) {
    return "Task ownership is not available yet. Nothing was changed.";
  }
  if (raw.includes("CASE_TASK_ALREADY_CLAIMED")) return "A colleague claimed this task first. The list has been refreshed.";
  if (raw.includes("CASE_TASK_NOT_CLAIMABLE") || raw.includes("CASE_TASK_NOT_ASSIGNABLE") || raw.includes("CASE_TASK_NOT_RELEASABLE")) {
    return "This task is already finished or cancelled. The list has been refreshed.";
  }
  if (raw.includes("42501") || /permission required|only the task owner/i.test(raw)) return "You do not have permission for this action.";
  if (/assignee is not an active user/i.test(raw)) return "That person cannot take WhatsApp tasks.";
  return "The action could not be completed. Nothing was changed. Please try again.";
}

export type OwnedPacket = { department: string; ownerUserId: string | null };

/**
 * "Team · Owner" labels for the conversation list. A packet is labelled "Unassigned" only when the lookup was
 * complete and found no open task; when it was capped (`complete` false) a packet with no entry gets no label
 * at all, because its real owner may simply have been cut off.
 */
export function buildOwnerLabels(input: {
  packetIds: readonly string[];
  ownership: ReadonlyMap<string, OwnedPacket>;
  complete: boolean;
  meUserId: string | null;
  staffNames: ReadonlyMap<string, string>;
}): Map<string, string> {
  const labels = new Map<string, string>();
  for (const packetId of input.packetIds) {
    const owned = input.ownership.get(packetId);
    if (!owned) {
      if (input.complete) labels.set(packetId, "Unassigned");
      continue;
    }
    const owner = !owned.ownerUserId
      ? "Unassigned"
      : owned.ownerUserId === input.meUserId
        ? "You"
        : input.staffNames.get(owned.ownerUserId) ?? "Another colleague";
    labels.set(packetId, owned.department ? `${humanize(owned.department)} · ${owner}` : owner);
  }
  return labels;
}
