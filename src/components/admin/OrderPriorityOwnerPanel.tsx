import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { overrideOrderPriority, reassignOrderOwner } from "@/lib/order-priority-owner-sla/orderPriorityOwnerSlaActions";
import { fetchOrderPriorityOwnerSlaFacts } from "@/lib/order-priority-owner-sla/orderPriorityOwnerSlaClient";
import { normalizeRole } from "@/lib/roleNormalization";
import { loadActiveStaff, type StaffOption } from "@/lib/staff/activeStaff";

type Urgency = "panic" | "standard";

/** Mirrors Core's role list; Core still decides. */
const CAN_CHANGE: readonly string[] = ["ADMIN", "SUPER_ADMIN", "OPERATIONS_MANAGER"];

/** Point 74: who looks after the order and whether it jumps the queue. Core records the reason and the old value. */
export default function OrderPriorityOwnerPanel({ orderId }: { orderId: string }) {
  const { role } = useAuth();
  const id = useId();
  const [saved, setSaved] = useState<{ urgency: Urgency; ownerId: string } | null>(null);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [urgency, setUrgency] = useState<Urgency>("standard");
  const [ownerId, setOwnerId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // One key per intended change, kept for a retry and dropped once saved.
  const keys = useRef(new Map<string, string>());
  const canChange = CAN_CHANGE.includes(normalizeRole(role) ?? "");

  useEffect(() => {
    if (!canChange) return;
    let current = true;
    Promise.all([fetchOrderPriorityOwnerSlaFacts(orderId), loadActiveStaff()]).then(
      ([facts, people]) => {
        if (!current) return;
        const now = { urgency: facts.priority.band === "panic" ? "panic" as const : "standard" as const, ownerId: facts.owner.userId ?? "" };
        setSaved(now);
        setUrgency(now.urgency);
        setOwnerId(now.ownerId);
        setStaff(people);
      },
      () => { if (current) setError("The priority and owner could not be read. Reopen the order to retry."); },
    );
    return () => { current = false; };
  }, [canChange, orderId]);

  if (!canChange) return null;

  const keyFor = (change: string) => {
    const existing = keys.current.get(change);
    if (existing) return existing;
    const created = `central:point74:${crypto.randomUUID()}`;
    keys.current.set(change, created);
    return created;
  };

  const save = async (before: { urgency: Urgency; ownerId: string }) => {
    setSaving(true);
    setError(null);
    const text = reason.trim();
    let now = before;
    try {
      if (urgency !== now.urgency) {
        const change = `priority|${urgency}|${text}`;
        await overrideOrderPriority({ orderId, dispatchUrgency: urgency, reason: text, idempotencyKey: keyFor(change) });
        keys.current.delete(change);
        now = { ...now, urgency };
        setSaved(now);
      }
      if (ownerId && ownerId !== now.ownerId) {
        const change = `owner|${ownerId}|${text}`;
        await reassignOrderOwner({ orderId, toUserId: ownerId, reason: text, idempotencyKey: keyFor(change) });
        keys.current.delete(change);
        now = { ...now, ownerId };
        setSaved(now);
      }
      setReason("");
      toast.success("Priority and owner saved");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The change could not be confirmed.");
    } finally {
      setSaving(false);
    }
  };

  const changed = saved !== null && (urgency !== saved.urgency || (ownerId !== "" && ownerId !== saved.ownerId));

  return (
    <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-3" data-point="74" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`} className="text-sm font-semibold">Priority and owner</h3>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {saved && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium">
              Priority
              <select className="mt-1 block min-h-10 w-full rounded-md border border-input bg-background px-2 text-sm font-normal" value={urgency}
                disabled={saving} onChange={(event) => { setUrgency(event.target.value === "panic" ? "panic" : "standard"); }}>
                <option value="standard">Standard</option>
                <option value="panic">Urgent, move to the front</option>
              </select>
            </label>
            <label className="text-xs font-medium">
              Owner
              <select className="mt-1 block min-h-10 w-full rounded-md border border-input bg-background px-2 text-sm font-normal" value={ownerId}
                disabled={saving} onChange={(event) => { setOwnerId(event.target.value); }}>
                <option value="" disabled>No owner</option>
                {ownerId && !staff.some((person) => person.id === ownerId) && <option value={ownerId}>Current owner</option>}
                {staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
              </select>
            </label>
          </div>
          {changed && (
            <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void save(saved); }}>
              <label className="min-w-0 flex-1 text-xs font-medium">
                Reason
                <Input className="mt-1 font-normal" maxLength={1000} value={reason} disabled={saving} onChange={(event) => { setReason(event.target.value); }} />
              </label>
              <Button type="submit" size="sm" disabled={saving || reason.trim().length < 3}>{saving ? "Saving…" : "Save"}</Button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
