import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { claimWhatsAppCaseTask, completeWhatsAppCaseTask, newCaseActionIdempotencyKey } from "@/lib/wa-governance/caseDecisionDesk";

const text = (row: Record<string, unknown>, key: string) => (typeof row[key] === "string" ? (row[key] as string) : "");
const label = (value: string) => value.replace(/_/g, " ").toLowerCase().replace(/^\S/, (letter) => letter.toUpperCase());

/** Core writes this for every message that is not an order. Staff need the plain version. */
function taskInstructions(instructions: string): string {
  return instructions.startsWith("Governed non-order case") ? "Read the message and answer it." : instructions;
}

/** The open tasks of one message. Core only lets the person who took a task complete it, so taking comes first. */
export function OperatorInboxCaseTasks({
  tasks,
  packetId,
  mayTriage,
  busy,
  onRun,
}: {
  tasks: Record<string, unknown>[];
  packetId: string;
  mayTriage: boolean;
  busy: boolean;
  onRun: (name: string, operation: () => Promise<unknown>, success: string) => Promise<void>;
}) {
  const { user } = useAuth();
  const [notes, setNotes] = useState<Record<string, string>>({});
  if (!tasks.length) return <p className="text-slate-500">No open tasks.</p>;
  return (
    <div className="space-y-2">
      <p className="font-semibold">Open tasks</p>
      {tasks.map((task) => {
        const id = text(task, "id");
        const owner = text(task, "assigned_user_id");
        const note = (notes[id] ?? "").trim();
        return (
          <div key={id} className="rounded border border-slate-200 p-2">
            <p className="font-medium">
              {label(text(task, "department"))} · {!owner ? "Nobody has it yet" : owner === user?.id ? "You have it" : "Someone else has it"}
            </p>
            <p className="mt-1 text-slate-600">{taskInstructions(text(task, "instructions"))}</p>
            {!owner ? (
              <Button
                type="button"
                size="sm"
                className="mt-2"
                disabled={busy || !mayTriage}
                onClick={() =>
                  void onRun(
                    `take-${id}`,
                    () => claimWhatsAppCaseTask(supabase, { taskId: id, idempotencyKey: newCaseActionIdempotencyKey("task-claim", id) }),
                    "This task is yours.",
                  )
                }
              >
                Take this task
              </Button>
            ) : owner === user?.id ? (
              <>
                <Input
                  className="mt-2"
                  aria-label="What was done?"
                  placeholder="What was done?"
                  value={notes[id] ?? ""}
                  onChange={(event) => setNotes((current) => ({ ...current, [id]: event.target.value }))}
                />
                <Button
                  type="button"
                  size="sm"
                  className="mt-2"
                  disabled={busy || !mayTriage || note.length < 2}
                  onClick={() =>
                    void onRun(
                      `task-${id}`,
                      () =>
                        completeWhatsAppCaseTask(supabase, {
                          taskId: id,
                          responsePayload: { note, packet_id: packetId },
                          idempotencyKey: newCaseActionIdempotencyKey("task-complete", id),
                        }),
                      "Task completed.",
                    )
                  }
                >
                  Complete task
                </Button>
              </>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
