import { describe, expect, it } from "vitest";
import {
  DEFAULT_WORK_QUEUE_FILTERS,
  applyWorkQueueFilters,
  availableActions,
  needsOverrideReason,
  buildOwnerLabels,
  buildQueueItems,
  classifyView,
  countByView,
  ownershipErrorMessage,
  urgencyOf,
  type WorkQueueTaskRow,
  groupByCustomer,
  type WorkQueueItem,
} from "./workQueueModel";

const NOW = Date.parse("2026-10-25T10:00:00Z");
const ME = "user-me";
const OTHER = "user-other";
const HOUR = 3_600_000;

function iso(offsetMs: number): string {
  return new Date(NOW + offsetMs).toISOString();
}

function task(over: Partial<WorkQueueTaskRow> & { id: string }, caseOver: Record<string, unknown> = {}): WorkQueueTaskRow {
  return {
    case_id: `case-${over.id}`,
    department: "CUSTOMER_SERVICE",
    assigned_user_id: null,
    task_type: "ACCOUNTABLE_RESPONSE_OWNER",
    instructions: "Confirm the 75 box enquiry with the customer",
    status: "OPEN",
    due_at: iso(8 * HOUR),
    created_at: iso(-HOUR),
    completed_at: null,
    whatsapp_communication_cases: {
      id: `case-${over.id}`,
      packet_id: `packet-${over.id}`,
      company_id: null,
      case_type: "ENQUIRY",
      status: "OPEN",
      accountable_team: "CUSTOMER_SERVICE",
      next_action: null,
      next_action_due_at: null,
      ...caseOver,
    },
    ...over,
  } as WorkQueueTaskRow;
}

const contacts = [
  { packetId: "packet-t1", customerName: "Asha Traders", phoneNumber: "919830000001" },
  { packetId: "packet-t2", customerName: null, phoneNumber: "919830000002" },
];
const staff = [{ userId: OTHER, displayName: "Ravi Kumar", department: "Customer Service" }];

describe("classifyView", () => {
  it("routes tasks to exactly one tab", () => {
    expect(classifyView({ status: "OPEN", assigned_user_id: null }, { status: "OPEN" }, ME)).toBe("needs_action");
    expect(classifyView({ status: "IN_PROGRESS", assigned_user_id: ME }, { status: "OPEN" }, ME)).toBe("my_tasks");
    expect(classifyView({ status: "IN_PROGRESS", assigned_user_id: OTHER }, { status: "OPEN" }, ME)).toBe("needs_action");
    expect(classifyView({ status: "BLOCKED", assigned_user_id: ME }, { status: "OPEN" }, ME)).toBe("waiting");
    expect(classifyView({ status: "OPEN", assigned_user_id: null }, { status: "AWAITING_CUSTOMER" }, ME)).toBe("waiting");
    expect(classifyView({ status: "OPEN", assigned_user_id: null }, { status: "NEEDS_CLARIFICATION" }, ME)).toBe("waiting");
    expect(classifyView({ status: "COMPLETED", assigned_user_id: ME }, { status: "CLOSED" }, ME)).toBe("completed");
  });

  it("lists nothing for cancelled tasks or tasks on closed cases", () => {
    expect(classifyView({ status: "CANCELLED", assigned_user_id: null }, { status: "OPEN" }, ME)).toBeNull();
    expect(classifyView({ status: "OPEN", assigned_user_id: null }, { status: "CLOSED" }, ME)).toBeNull();
    expect(classifyView({ status: "OPEN", assigned_user_id: null }, { status: "CANCELLED" }, ME)).toBeNull();
  });

  it("never treats a task as mine when the viewer is unknown", () => {
    expect(classifyView({ status: "OPEN", assigned_user_id: ME }, { status: "OPEN" }, null)).toBe("needs_action");
  });
});

describe("urgencyOf", () => {
  it("separates overdue, due soon and on track", () => {
    expect(urgencyOf(iso(-1), NOW)).toBe("overdue");
    expect(urgencyOf(iso(2 * HOUR), NOW)).toBe("due_soon");
    expect(urgencyOf(iso(5 * HOUR), NOW)).toBe("normal");
    expect(urgencyOf(null, NOW)).toBe("normal");
    expect(urgencyOf("not-a-date", NOW)).toBe("normal");
  });
});

describe("buildQueueItems", () => {
  const rows = [
    task({ id: "t1", assigned_user_id: OTHER, due_at: iso(-HOUR) }, { company_id: "company-1" }),
    task({ id: "t2" }),
    task({ id: "t3", status: "CANCELLED" }),
    task({ id: "t4", status: "COMPLETED", completed_at: iso(-2 * HOUR) }),
  ];
  const items = buildQueueItems({ tasks: rows, contacts, staff, meUserId: ME, now: NOW });

  it("drops unlisted tasks and keeps the rest", () => {
    expect(items.map((item) => item.taskId).sort()).toEqual(["t1", "t2", "t4"]);
    expect(countByView(items)).toEqual({ needs_action: 2, my_tasks: 0, waiting: 0, completed: 1 });
  });

  it("derives identity status, owner and customer label without exposing raw ids", () => {
    const t1 = items.find((item) => item.taskId === "t1")!;
    expect(t1.identity).toBe("verified");
    expect(t1.ownerLabel).toBe("Ravi Kumar");
    expect(t1.customerLabel).toBe("Asha Traders");
    expect(t1.urgency).toBe("overdue");
    const t2 = items.find((item) => item.taskId === "t2")!;
    expect(t2.identity).toBe("unverified");
    expect(t2.ownerLabel).toBe("Unassigned");
    expect(t2.customerLabel).toBe("+919830000002");
    expect(JSON.stringify(items.map((item) => item.ownerLabel))).not.toContain(OTHER);
  });

  it("labels unknown colleagues generically and the viewer as You", () => {
    const mine = buildQueueItems({ tasks: [task({ id: "t1", assigned_user_id: ME })], contacts, staff: [], meUserId: ME, now: NOW });
    expect(mine[0].ownerLabel).toBe("You");
    const stranger = buildQueueItems({ tasks: [task({ id: "t1", assigned_user_id: "someone-else" })], contacts, staff: [], meUserId: ME, now: NOW });
    expect(stranger[0].ownerLabel).toBe("Another colleague");
  });

  it("falls back to the case next action, then the task type", () => {
    const withAction = buildQueueItems({
      tasks: [task({ id: "t1" }, { next_action: "Call the buyer about the 75 box quantity" })],
      contacts, staff, meUserId: ME, now: NOW,
    });
    expect(withAction[0].nextAction).toBe("Call the buyer about the 75 box quantity");
    expect(items.find((item) => item.taskId === "t2")!.nextAction).toBe("Accountable Response Owner");
  });

  it("truncates long summaries to one line", () => {
    const long = buildQueueItems({
      tasks: [task({ id: "t1", instructions: `line one\n${"x".repeat(400)}` })],
      contacts, staff, meUserId: ME, now: NOW,
    });
    expect(long[0].summary.length).toBeLessThanOrEqual(180);
    expect(long[0].summary).not.toContain("\n");
  });
});

describe("applyWorkQueueFilters", () => {
  const rows = [
    task({ id: "t1", due_at: iso(-HOUR) }, { company_id: "c1" }),
    task({ id: "t2", due_at: iso(2 * HOUR), department: "SALES" }),
    task({ id: "t5", due_at: iso(-3 * HOUR), assigned_user_id: OTHER }),
    task({ id: "t6", due_at: iso(-3 * HOUR) }),
    task({ id: "t7", assigned_user_id: ME, status: "IN_PROGRESS" }),
  ];
  const items = buildQueueItems({
    tasks: rows,
    contacts: [...contacts, { packetId: "packet-t5", customerName: "Zed", phoneNumber: "91983" }],
    staff, meUserId: ME, now: NOW,
  });

  it("defaults to Needs Action, most urgent and unassigned first", () => {
    const list = applyWorkQueueFilters(items, DEFAULT_WORK_QUEUE_FILTERS);
    // Overdue first; within the same urgency, unassigned (claimable) work ahead of owned work, then oldest due.
    expect(list.map((item) => item.taskId)).toEqual(["t6", "t1", "t5", "t2"]);
  });

  it("filters by tab, department, urgency, identity and search", () => {
    expect(applyWorkQueueFilters(items, { ...DEFAULT_WORK_QUEUE_FILTERS, view: "my_tasks" }).map((item) => item.taskId)).toEqual(["t7"]);
    expect(applyWorkQueueFilters(items, { ...DEFAULT_WORK_QUEUE_FILTERS, department: "SALES" }).map((item) => item.taskId)).toEqual(["t2"]);
    expect(applyWorkQueueFilters(items, { ...DEFAULT_WORK_QUEUE_FILTERS, urgency: "overdue" })).toHaveLength(3);
    expect(applyWorkQueueFilters(items, { ...DEFAULT_WORK_QUEUE_FILTERS, unverifiedOnly: true }).every((item) => item.identity === "unverified")).toBe(true);
    expect(applyWorkQueueFilters(items, { ...DEFAULT_WORK_QUEUE_FILTERS, search: "asha" }).map((item) => item.taskId)).toEqual(["t1"]);
    expect(applyWorkQueueFilters(items, { ...DEFAULT_WORK_QUEUE_FILTERS, search: "ravi" }).map((item) => item.taskId)).toEqual(["t5"]);
    expect(applyWorkQueueFilters(items, { ...DEFAULT_WORK_QUEUE_FILTERS, search: "nothing matches this" })).toEqual([]);
  });

  it("orders Completed by most recent completion", () => {
    const done = buildQueueItems({
      tasks: [
        task({ id: "t1", status: "COMPLETED", completed_at: iso(-5 * HOUR) }),
        task({ id: "t2", status: "COMPLETED", completed_at: iso(-HOUR) }),
      ],
      contacts, staff, meUserId: ME, now: NOW,
    });
    expect(applyWorkQueueFilters(done, { ...DEFAULT_WORK_QUEUE_FILTERS, view: "completed" }).map((item) => item.taskId)).toEqual(["t2", "t1"]);
  });
});

describe("availableActions (UI hint; Core re-checks every call)", () => {
  const noPerms = { triage: false, supervise: false };
  it("offers Claim only on unassigned active tasks and only to triage staff", () => {
    expect(availableActions({ view: "needs_action", ownerUserId: null }, ME, { triage: true, supervise: false })).toEqual(["open", "claim"]);
    expect(availableActions({ view: "needs_action", ownerUserId: null }, ME, noPerms)).toEqual(["open"]);
    expect(availableActions({ view: "needs_action", ownerUserId: OTHER }, ME, { triage: true, supervise: false })).toEqual(["open"]);
  });

  it("lets owners complete and return, and managers assign or release others' tasks", () => {
    expect(availableActions({ view: "my_tasks", ownerUserId: ME }, ME, { triage: true, supervise: false })).toEqual(["open", "release", "complete"]);
    expect(availableActions({ view: "needs_action", ownerUserId: OTHER }, ME, { triage: true, supervise: true })).toEqual(["open", "assign", "release"]);
    expect(availableActions({ view: "needs_action", ownerUserId: null }, ME, { triage: false, supervise: true })).toEqual(["open", "assign"]);
  });

  it("offers only Review on completed work", () => {
    expect(availableActions({ view: "completed", ownerUserId: ME }, ME, { triage: true, supervise: true })).toEqual(["open"]);
  });
});

describe("ownershipErrorMessage", () => {
  it("maps Core errors to plain language and hides internals", () => {
    expect(ownershipErrorMessage("CASE_TASK_ALREADY_CLAIMED")).toMatch(/colleague claimed/);
    expect(ownershipErrorMessage("CASE_TASK_NOT_CLAIMABLE: task is completed")).toMatch(/finished or cancelled/);
    expect(ownershipErrorMessage("WhatsApp assignment permission required")).toMatch(/permission/);
    expect(ownershipErrorMessage("ownership supervisor role required to assign tasks")).toMatch(/Only supervisors/);
    expect(ownershipErrorMessage("assignee is not an active user with WhatsApp triage permission")).toMatch(/cannot take/);
    expect(ownershipErrorMessage("relation \"x\" does not exist")).toBe("The action could not be completed. Nothing was changed. Please try again.");
  });
});

describe("override reasons and release-state handling", () => {
  it("requires a reason only when the task belongs to someone else", () => {
    expect(needsOverrideReason({ ownerUserId: null }, ME)).toBe(false);
    expect(needsOverrideReason({ ownerUserId: ME }, ME)).toBe(false);
    expect(needsOverrideReason({ ownerUserId: OTHER }, ME)).toBe(true);
  });

  it("explains a missing reason and a not-yet-released backend in plain language", () => {
    expect(ownershipErrorMessage("CASE_TASK_OVERRIDE_REASON_REQUIRED: a reason is required")).toMatch(/reason is required/);
    expect(ownershipErrorMessage("Could not find the function public.whatsapp_claim_case_task(p_idempotency_key, p_task_id) in the schema cache")).toBe(
      "Task ownership is not available yet. Nothing was changed.",
    );
    expect(ownershipErrorMessage("function public.whatsapp_release_case_task(uuid, text, text) does not exist")).toBe(
      "Task ownership is not available yet. Nothing was changed.",
    );
    expect(ownershipErrorMessage("relation public.something_else does not exist")).toBe(
      "The action could not be completed. Nothing was changed. Please try again.",
    );
  });
});

describe("unanswered customer message classification", () => {
  const reply = (unanswered: boolean) => ({
    unanswered,
    lastInboundAt: iso(-HOUR),
    lastInboundSnippet: "Need 75 boxes of mixed baklawa by Friday",
  });
  const withReply = (id: string, state: ReturnType<typeof reply> | undefined) => [
    { packetId: `packet-${id}`, customerName: "Asha", phoneNumber: "919800000001", ...(state ? { reply: state } : {}) },
  ];
  const build = (t: WorkQueueTaskRow, id: string, state: ReturnType<typeof reply> | undefined, me: string | null = ME) =>
    buildQueueItems({ tasks: [t], contacts: withReply(id, state), staff: [], meUserId: me, now: NOW })[0];

  it("moves an awaiting-customer case with an unanswered inbound message into Needs Action", () => {
    const t = task({ id: "a" }, { status: "AWAITING_CUSTOMER" });
    expect(classifyView(t, t.whatsapp_communication_cases, ME)).toBe("waiting");
    expect(classifyView(t, t.whatsapp_communication_cases, ME, true)).toBe("needs_action");
    const item = build(t, "a", reply(true));
    expect(item.view).toBe("needs_action");
    expect(item.newMessage).toBe(true);
    expect(item.statusLabel).toBe("New message · Needs review");
    expect(item.summary).toBe("Need 75 boxes of mixed baklawa by Friday");
    expect(item.nextAction).toBe("Assign or reply");
  });

  it("treats blocked and needs-clarification tasks with an unanswered message the same way", () => {
    const blocked = task({ id: "b", status: "BLOCKED" });
    expect(build(blocked, "b", reply(true)).view).toBe("needs_action");
    const clarify = task({ id: "c" }, { status: "NEEDS_CLARIFICATION" });
    expect(build(clarify, "c", reply(true)).view).toBe("needs_action");
  });

  it("keeps work the viewer already owns in My Tasks but still flags the new message", () => {
    const mine = task({ id: "d", assigned_user_id: ME }, { status: "AWAITING_CUSTOMER" });
    const item = build(mine, "d", reply(true));
    expect(item.view).toBe("my_tasks");
    expect(item.newMessage).toBe(true);
    const theirs = task({ id: "e", assigned_user_id: OTHER }, { status: "AWAITING_CUSTOMER" });
    expect(build(theirs, "e", reply(true)).view).toBe("needs_action");
  });

  it("leaves a genuinely waiting conversation (we replied last) in Waiting", () => {
    const t = task({ id: "f" }, { status: "AWAITING_CUSTOMER" });
    const item = build(t, "f", reply(false));
    expect(item.view).toBe("waiting");
    expect(item.newMessage).toBe(false);
  });

  it("falls back to the case status when the message read failed (no reply field)", () => {
    const t = task({ id: "g" }, { status: "AWAITING_CUSTOMER" });
    expect(build(t, "g", undefined).view).toBe("waiting");
  });

  it("never reopens completed, cancelled or closed work", () => {
    expect(build(task({ id: "h", status: "COMPLETED" }), "h", reply(true)).view).toBe("completed");
    expect(build(task({ id: "i", status: "COMPLETED" }), "i", reply(true)).newMessage).toBe(false);
    expect(build(task({ id: "j", status: "CANCELLED" }), "j", reply(true))).toBeUndefined();
    expect(build(task({ id: "k" }, { status: "CLOSED" }), "k", reply(true))).toBeUndefined();
  });

  it("lists new messages ahead of other work at the same urgency", () => {
    const quiet = task({ id: "m1" });
    const fresh = task({ id: "m2" }, { status: "AWAITING_CUSTOMER" });
    const items = buildQueueItems({
      tasks: [quiet, fresh],
      contacts: [
        { packetId: "packet-m1", customerName: "Quiet", phoneNumber: null, reply: reply(false) },
        { packetId: "packet-m2", customerName: "Fresh", phoneNumber: null, reply: reply(true) },
      ],
      staff: [],
      meUserId: ME,
      now: NOW,
    });
    const shown = applyWorkQueueFilters(items, { ...DEFAULT_WORK_QUEUE_FILTERS });
    expect(shown.map((item) => item.taskId)).toEqual(["m2", "m1"]);
    expect(countByView(items).needs_action).toBe(2);
  });
});

describe("card heading", () => {
  const input = {
    tasks: [task({ id: "t1" }, { company_id: "company-1" })],
    contacts,
    staff,
    meUserId: ME,
    now: NOW,
  };

  it("is the matched customer, with the sender kept beside it and both searchable", () => {
    const items = buildQueueItems({ ...input, companyNames: new Map([["company-1", "Nair Sweets"]]) });
    expect(items[0]).toMatchObject({ customerLabel: "Nair Sweets", senderName: "Asha Traders" });
    for (const search of ["nair", "asha"]) {
      expect(applyWorkQueueFilters(items, { ...DEFAULT_WORK_QUEUE_FILTERS, search })).toHaveLength(1);
    }
  });

  it("falls back to the sender when the customer name could not be read", () => {
    expect(buildQueueItems(input)[0]).toMatchObject({ customerLabel: "Asha Traders", senderName: null });
  });
});

describe("buildOwnerLabels", () => {
  const ownership = new Map([
    ["p-mine", { department: "CUSTOMER_SERVICE", ownerUserId: ME }],
    ["p-other", { department: "SALES", ownerUserId: OTHER }],
    ["p-open", { department: "CUSTOMER_SERVICE", ownerUserId: null }],
  ]);
  const base = { packetIds: ["p-mine", "p-other", "p-open", "p-none"], ownership, meUserId: ME, staffNames: new Map([[OTHER, "Asha"]]) };

  it("labels owners and confirms Unassigned only after a complete lookup", () => {
    const labels = buildOwnerLabels({ ...base, complete: true });
    expect(labels.get("p-mine")).toBe("Customer Service · You");
    expect(labels.get("p-other")).toBe("Sales · Asha");
    expect(labels.get("p-open")).toBe("Customer Service · Unassigned");
    expect(labels.get("p-none")).toBe("Unassigned");
  });

  it("never calls a packet Unassigned when the lookup was capped", () => {
    const labels = buildOwnerLabels({ ...base, complete: false });
    expect(labels.has("p-none")).toBe(false);
    expect(labels.get("p-mine")).toBe("Customer Service · You");
  });

  it("falls back to a neutral name for an owner missing from the staff directory", () => {
    const labels = buildOwnerLabels({ ...base, complete: true, staffNames: new Map() });
    expect(labels.get("p-other")).toBe("Sales · Another colleague");
  });
});

describe("groupByCustomer", () => {
  const item = (taskId: string, phoneNumber: string | null, lastInboundAt: string | null) =>
    ({ taskId, packetId: `p-${taskId}`, phoneNumber, lastInboundAt, view: "needs_action" }) as WorkQueueItem;

  it("shows a customer once, led by their latest message, in the place of their first task", () => {
    const rows = groupByCustomer([
      item("a", "+91 98000 00000", "2026-12-28T10:00:00Z"),
      item("b", null, null),
      item("c", "919800000000", "2026-12-29T10:00:00Z"),
    ]);
    expect(rows.map((row) => [row.lead.taskId, row.others.map((other) => other.taskId)])).toEqual([
      ["c", ["a"]],
      ["b", []],
    ]);
  });

  it("counts customers, not tasks", () => {
    expect(countByView([item("a", "919800000000", null), item("c", "919800000000", null)]).needs_action).toBe(1);
  });
});
