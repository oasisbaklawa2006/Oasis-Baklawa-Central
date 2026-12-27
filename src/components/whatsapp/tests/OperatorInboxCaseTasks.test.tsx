import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { claim, complete } = vi.hoisted(() => ({ claim: vi.fn(), complete: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
vi.mock("@/lib/wa-governance/caseDecisionDesk", () => ({
  claimWhatsAppCaseTask: claim,
  completeWhatsAppCaseTask: complete,
  newCaseActionIdempotencyKey: () => "key",
}));

import { OperatorInboxCaseTasks } from "../OperatorInboxCaseTasks";

const onRun = vi.fn(async (_name: string, operation: () => Promise<unknown>) => {
  await operation();
});
const show = (assigned: string | null) =>
  render(
    <OperatorInboxCaseTasks
      tasks={[{ id: "t1", department: "CUSTOMER_SERVICE", assigned_user_id: assigned, instructions: "Governed non-order case requires accountable department action." }]}
      packetId="p1"
      mayTriage
      busy={false}
      onRun={onRun}
    />,
  );

describe("OperatorInboxCaseTasks", () => {
  beforeEach(() => vi.clearAllMocks());

  it("asks for the task to be taken before it can be completed", () => {
    show(null);
    expect(screen.getByText("Read the message and answer it.")).toBeInTheDocument();
    expect(screen.queryByText("Complete task")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Take this task"));
    expect(claim).toHaveBeenCalledWith({}, { taskId: "t1", idempotencyKey: "key" });
  });

  it("lets the owner complete it, with a note", () => {
    show("me");
    expect(screen.getByText("Complete task")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("What was done?"), { target: { value: "Called back" } });
    fireEvent.click(screen.getByText("Complete task"));
    expect(complete).toHaveBeenCalledWith({}, expect.objectContaining({ taskId: "t1", responsePayload: { note: "Called back", packet_id: "p1" } }));
  });

  it("offers nothing on someone else's task", () => {
    show("other");
    expect(screen.getByText(/Someone else has it/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
