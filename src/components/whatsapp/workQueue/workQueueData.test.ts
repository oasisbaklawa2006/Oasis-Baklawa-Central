import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { fetchReplyStates } from "./workQueueData";

type Row = { packet_id: string; direction: string; content: string | null; created_at: string };

/** Minimal PostgREST-shaped fake: from().select().in().order().range() resolves rows (newest first). */
function fakeClient(rows: Row[], opts: { failChunkContaining?: string; pageSize?: number } = {}) {
  const calls: string[][] = [];
  const client = {
    from() {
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
  return { client: client as unknown as SupabaseClient, calls };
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
