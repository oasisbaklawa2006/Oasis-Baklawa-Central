import { describe, expect, it } from "vitest";
import { withCustomerHistory } from "../operatorInboxReplies";
import type { Message } from "../operatorInboxTypes";

const message = (id: string, created_at: string) => ({ id, created_at }) as Message;

describe("withCustomerHistory", () => {
  it("adds the customer's other messages in time order, each once", () => {
    const thread = [message("a", "2026-12-28T18:25:00Z")];
    const history = [message("b", "2026-12-29T09:30:00Z"), message("a", "2026-12-28T18:25:00Z")];
    expect(withCustomerHistory(thread, history).map((m) => m.id)).toEqual(["a", "b"]);
  });

  it("keeps the open thread when there is no history", () => {
    const thread = [message("a", "2026-12-28T18:25:00Z")];
    expect(withCustomerHistory(thread, [])).toBe(thread);
  });
});
