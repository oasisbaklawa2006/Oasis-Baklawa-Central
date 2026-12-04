import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OperatorInboxPacketRow } from "../OperatorInboxPacketRow";
import type { OperatorInboxPacket } from "../operatorInboxTypes";

function packet(messages: OperatorInboxPacket["messages"]): OperatorInboxPacket {
  return {
    id: "p1",
    contact_id: "c1",
    fragment_count: 1,
    status: "open",
    first_message_at: "2026-12-04T10:00:00Z",
    last_message_at: "2026-12-04T10:00:00Z",
    stitched_content: "Need 75 boxes",
    customer_name: "Asha Traders",
    phone_number: "+919800000001",
    messages,
  };
}
const inbound = { id: "m1", content: "Need 75 boxes by Friday", message_type: "text", direction: "inbound" as const, created_at: "2026-12-04T10:00:00Z", packet_sequence: 1 };
const outbound = { ...inbound, id: "m2", direction: "outbound" as const, content: "Sure", created_at: "2026-12-04T10:05:00Z" };

function renderRow(p: OperatorInboxPacket, teamOwnerLabel?: string) {
  return render(<OperatorInboxPacketRow packet={p} selected={false} pinned={false} onSelect={vi.fn()} onPin={vi.fn()} teamOwnerLabel={teamOwnerLabel} />);
}

describe("OperatorInboxPacketRow", () => {
  it("shows name, phone, snippet, plain status and team/owner for an unanswered message", () => {
    renderRow(packet([inbound]), "Customer Service · Unassigned");
    expect(screen.getByText("Asha Traders")).toBeTruthy();
    expect(screen.getByText("+919800000001")).toBeTruthy();
    expect(screen.getByText("Need 75 boxes by Friday")).toBeTruthy();
    expect(screen.getByText("New message · Needs review")).toBeTruthy();
    expect(screen.getByText("No reply yet")).toBeTruthy();
    expect(screen.getByText("Customer Service · Unassigned")).toBeTruthy();
  });

  it("hides the new-message flag once an operator has replied and drops raw counters", () => {
    const { container } = renderRow(packet([inbound, outbound]));
    expect(screen.queryByText("New message · Needs review")).toBeNull();
    expect(screen.queryByText("No reply yet")).toBeNull();
    expect(screen.getByText("Replied")).toBeTruthy();
    expect(container.textContent).not.toMatch(/in \d+ · out \d+|fragments|SLA /);
    // Ownership was not read, so no owner line is shown: never a guessed "Unassigned".
    expect(container.querySelector("[data-operator-inbox-team-owner]")).toBeNull();
  });

  it("clamps the snippet to two lines", () => {
    const { container } = renderRow(packet([inbound]));
    expect(container.querySelector("[data-operator-inbox-snippet]")?.className).toContain("line-clamp-2");
  });
});
