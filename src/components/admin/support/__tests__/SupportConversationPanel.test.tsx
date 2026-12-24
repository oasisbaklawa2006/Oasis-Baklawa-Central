import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import SupportConversationPanel from "../SupportConversationPanel";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const TICKET = "11111111-1111-4111-8111-111111111111";
const MESSAGE = "22222222-2222-4222-8222-222222222222";
const row = { message_id: MESSAGE, author_kind: "buyer", author_name: "Asha", body: "Where is it?", created_at: "2026-12-24T10:00:00Z" };

describe("SupportConversationPanel", () => {
  it("retries a lost answer with the same key and clears the box once sent", async () => {
    const posts: unknown[] = [];
    const client = {
      rpc: vi.fn(async (name: string, args?: Record<string, unknown>) => {
        if (name === "staff_support_messages_v1") return { data: [row], error: null };
        posts.push(args?.p_idempotency_key);
        return posts.length === 1 ? { data: null, error: { message: "network" } } : { data: [{ message_id: MESSAGE }], error: null };
      }),
    };
    const onReplied = vi.fn();
    render(<SupportConversationPanel ticketId={TICKET} closed={false} client={client} onReplied={onReplied} />);
    const box = await screen.findByLabelText("Reply to the customer");
    fireEvent.change(box, { target: { value: "On its way" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("will not be sent twice");
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    await waitFor(() => expect(onReplied).toHaveBeenCalledOnce());
    expect(posts[1]).toBe(posts[0]);
    expect(box).toHaveValue("");
  });

  it("offers no reply box on a closed ticket", async () => {
    const client = { rpc: vi.fn().mockResolvedValue({ data: [row], error: null }) };
    render(<SupportConversationPanel ticketId={TICKET} closed client={client} />);
    expect(await screen.findByText("Where is it?")).toBeInTheDocument();
    expect(screen.queryByLabelText("Reply to the customer")).not.toBeInTheDocument();
  });
});
