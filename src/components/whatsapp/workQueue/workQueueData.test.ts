import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { fetchNeedsActionCount, fetchPacketOwnership, fetchReplyStates, readReplyStates } from "./workQueueData";

type Row = { packet_id: string; direction: string; content: string | null; created_at: string; status?: string; provider?: string };

/** Minimal PostgREST-shaped fake: from().select().in().order().range() resolves rows (newest first). */
function fakeClient(rows: Row[], opts: { failChunkContaining?: string; pageSize?: number; replies?: Row[]; failReplies?: boolean } = {}) {
  const calls: string[][] = [];
  const replyFilters: Map<string, readonly string[]>[] = [];
  const replyQuery = () => {
    const filters = new Map<string, readonly string[]>();
    replyFilters.push(filters);
    const query = {
      in(column: string, values: readonly string[]) {
        filters.set(column, values);
        return query;
      },
      order: () => ({
        range: (from: number, to: number) => {
          const packetIds = filters.get("packet_id");
          if (!packetIds) throw new Error("Missing packet_id filter");
          return Promise.resolve(
            opts.failReplies
              ? { data: null, error: { message: "boom" } }
              : {
                  data: (opts.replies ?? []).filter((r) => packetIds.includes(r.packet_id)).slice(from, to + 1),
                  error: null,
                },
          );
        },
      }),
    };
    return query;
  };
  const client = {
    from(table: string) {
      if (table === "whatsapp_operator_reply_outbox") return { select: replyQuery };
      return {
        select() {
          return {
            in(_column: string, ids: string[]) {
              calls.push([...ids]);
              return {
                order() {
                  return {
                    range(from: number, to: number) {
                      if (opts.failChunkContaining && ids.includes(opts.failChunkContaining)) {
                        return Promise.resolve({ data: null, error: { message: "boom" } });
                      }
                      const matching = rows
                        .filter((row) => ids.includes(row.packet_id))
                        .sort((a, b) => b.created_at.localeCompare(a.created_at));
                      return Promise.resolve({ data: matching.slice(from, to + 1), error: null });
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient, calls, replyFilters };
}

const row = (packet_id: string, direction: string, at: string, content: string | null = `${direction}@${at}`): Row => ({
  packet_id,
  direction,
  content,
  created_at: `2026-12-04T${at}:00Z`,
});

describe("fetchReplyStates", () => {
  it("marks a packet unanswered only when its newest message is inbound", async () => {
    const { client } = fakeClient([
      row("p-new", "inbound", "10:00", "Need 75 boxes"),
      row("p-replied", "inbound", "09:00", "Hello"),
      row("p-replied", "outbound", "09:30"),
      row("p-followup", "inbound", "08:00"),
      row("p-followup", "outbound", "08:10"),
      row("p-followup", "inbound", "08:20", "Any update?"),
    ]);
    const states = await fetchReplyStates(client, ["p-new", "p-replied", "p-followup"]);
    expect(states.get("p-new")).toMatchObject({ unanswered: true, lastInboundSnippet: "Need 75 boxes" });
    expect(states.get("p-replied")).toMatchObject({ unanswered: false, lastInboundSnippet: "Hello" });
    expect(states.get("p-followup")).toMatchObject({ unanswered: true, lastInboundSnippet: "Any update?" });
  });

  it("omits a packet with no messages so the queue falls back to case status", async () => {
    const { client } = fakeClient([row("p1", "inbound", "10:00")]);
    const states = await fetchReplyStates(client, ["p1", "p-empty"]);
    expect(states.has("p1")).toBe(true);
    expect(states.has("p-empty")).toBe(false);
  });

  it("splits large id lists into chunks of at most 55 and reads every chunk", async () => {
    const ids = Array.from({ length: 130 }, (_, i) => `p${i}`);
    const { client, calls } = fakeClient(ids.map((id) => row(id, "inbound", "10:00")));
    const states = await fetchReplyStates(client, ids);
    expect(states.size).toBe(130);
    expect(calls.length).toBe(3);
    expect(Math.max(...calls.map((call) => call.length))).toBeLessThanOrEqual(55);
  });

  it("a failing chunk does not poison the others", async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `p${i}`);
    const { client } = fakeClient(ids.map((id) => row(id, "inbound", "10:00")), { failChunkContaining: "p60" });
    const states = await fetchReplyStates(client, ids);
    expect(states.has("p0")).toBe(true);
    expect(states.has("p60")).toBe(false);
    expect(states.has("p119")).toBe(true);
  });

  it("returns an empty map for no packets without querying", async () => {
    const { client, calls } = fakeClient([]);
    expect((await fetchReplyStates(client, [])).size).toBe(0);
    expect(calls.length).toBe(0);
  });
});

describe("reply state: failed replies and completeness", () => {
  it("does not count a hard-failed operator reply as answering the customer", async () => {
    const failed = { ...row("p1", "outbound", "10:05"), provider: "operator_reply", status: "failed" };
    const sent = { ...row("p2", "outbound", "10:05"), provider: "operator_reply", status: "sent" };
    const { client } = fakeClient([row("p1", "inbound", "10:00", "Need boxes"), failed, row("p2", "inbound", "10:00"), sent]);
    const { states, complete } = await readReplyStates(client, ["p1", "p2"]);
    expect(complete).toBe(true);
    expect(states.get("p1")).toMatchObject({ unanswered: true, lastInboundSnippet: "Need boxes" });
    expect(states.get("p2")?.unanswered).toBe(false);
  });

  it("counts a staff reply from the outbox only when it is newer than the customer's last message", async () => {
    const { client, replyFilters } = fakeClient(
      // Production returns these UTC values without an offset.
      [
        { ...row("p1", "inbound", "10:00"), created_at: "2026-12-04T10:00:00" },
        { ...row("p2", "inbound", "10:00"), created_at: "2026-12-04T10:00:00" },
      ],
      { replies: [{ ...row("p1", "outbound", "10:05") }, { ...row("p2", "outbound", "09:55") }] },
    );
    const { states, complete } = await readReplyStates(client, ["p1", "p2"]);
    expect(complete).toBe(true);
    expect(states.get("p1")).toMatchObject({ unanswered: false, lastInboundAt: "2026-12-04T10:00:00Z" });
    expect(states.get("p2")?.unanswered).toBe(true);
    const [filters] = replyFilters;
    expect(filters.get("message_origin")).toEqual(["STAFF"]);
    for (const status of ["FAILED_FINAL", "QUARANTINED", "CANCELLED"]) expect(filters.get("status")).not.toContain(status);
  });

  it("reports incomplete when the outbox cannot be read", async () => {
    const { client } = fakeClient([row("p1", "inbound", "10:00")], { failReplies: true });
    const { states, complete } = await readReplyStates(client, ["p1"]);
    expect(complete).toBe(false);
    expect(states.get("p1")?.unanswered).toBe(true);
  });

  it("reports incomplete when any read fails", async () => {
    const ids = Array.from({ length: 70 }, (_, i) => `p${i}`);
    const { client } = fakeClient(ids.map((id) => row(id, "inbound", "10:00")), { failChunkContaining: "p60" });
    const { states, complete } = await readReplyStates(client, ids);
    expect(complete).toBe(false);
    expect(states.has("p0")).toBe(true);
  });
});

/** Fake for the badge loader: tasks table (select/in/order/limit) plus the messages table. */
function badgeClient(opts: { tasks: Record<string, unknown>[]; messages: Row[]; failMessages?: boolean }) {
  const client = {
    from(table: string) {
      const isOutbox = table === "whatsapp_operator_reply_outbox";
      return {
        select() {
          const chain = {
            in(_column: string, ids: string[]) {
              return {
                ...chain,
                order() {
                  return {
                    limit: () => Promise.resolve({ data: opts.tasks, error: null }),
                    range: (from: number, to: number) =>
                      opts.failMessages
                        ? Promise.resolve({ data: null, error: { message: "boom" } })
                        : Promise.resolve({
                            data: (isOutbox ? [] : opts.messages)
                              .filter((m) => ids.includes(m.packet_id))
                              .sort((a, b) => b.created_at.localeCompare(a.created_at))
                              .slice(from, to + 1),
                            error: null,
                          }),
                  };
                },
              };
            },
          };
          return chain;
        },
      };
    },
  };
  return client as unknown as SupabaseClient;
}

function taskRow(id: string, caseStatus = "AWAITING_CUSTOMER") {
  return {
    id,
    case_id: `case-${id}`,
    department: "CUSTOMER_SERVICE",
    assigned_user_id: null,
    task_type: "ACCOUNTABLE_RESPONSE_OWNER",
    instructions: "x",
    status: "OPEN",
    due_at: null,
    created_at: null,
    completed_at: null,
    whatsapp_communication_cases: {
      id: `case-${id}`,
      packet_id: `packet-${id}`,
      company_id: null,
      case_type: "ENQUIRY",
      status: caseStatus,
      accountable_team: null,
      next_action: null,
      next_action_due_at: null,
    },
  };
}

describe("fetchNeedsActionCount", () => {
  it("counts an awaiting-customer task whose customer is actually waiting", async () => {
    const client = badgeClient({ tasks: [taskRow("a"), taskRow("b")], messages: [row("packet-a", "inbound", "10:00"), row("packet-b", "outbound", "10:00")] });
    expect(await fetchNeedsActionCount(client, "me")).toBe(1);
  });

  it("returns null (unknown), not 0, when the message read fails", async () => {
    const client = badgeClient({ tasks: [taskRow("a")], messages: [], failMessages: true });
    expect(await fetchNeedsActionCount(client, "me")).toBeNull();
  });

  it("returns null when the 500-task cap may have hidden actionable work", async () => {
    const tasks = Array.from({ length: 500 }, (_, i) => taskRow(`t${i}`));
    const client = badgeClient({ tasks, messages: [] });
    expect(await fetchNeedsActionCount(client, "me")).toBeNull();
  });
});

describe("fetchPacketOwnership", () => {
  it("returns owners for packets with an open task and marks the lookup complete", async () => {
    const client = badgeClient({ tasks: [{ ...taskRow("a"), assigned_user_id: "u-1" }], messages: [] });
    const { ownership, complete } = await fetchPacketOwnership(client, ["packet-a", "packet-b"]);
    expect(complete).toBe(true);
    expect(ownership.get("packet-a")).toMatchObject({ ownerUserId: "u-1", department: "CUSTOMER_SERVICE" });
    expect(ownership.has("packet-b")).toBe(false);
  });

  it("marks the lookup incomplete when the row cap is reached, so absent packets are not 'Unassigned'", async () => {
    const tasks = Array.from({ length: 500 }, (_, i) => taskRow(`t${i}`));
    const client = badgeClient({ tasks, messages: [] });
    const { complete } = await fetchPacketOwnership(client, ["packet-t0"]);
    expect(complete).toBe(false);
  });
});
