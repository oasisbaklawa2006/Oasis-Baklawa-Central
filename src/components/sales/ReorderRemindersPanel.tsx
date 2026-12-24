import { useCallback, useEffect, useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { defaultCoreRpcClient, type CoreRpcClient } from "@/lib/core-contracts/coreRpc";
import {
  listReorderReminders,
  refreshReorderReminders,
  updateReorderReminder,
  type ReorderAction,
  type ReorderFailure,
  type ReorderReminder,
} from "@/lib/core-contracts/reorderReminderContract";

const FAILURE: Record<ReorderFailure, string> = {
  unavailable: "Reorder reminders are not available in this environment yet.",
  forbidden: "Your role cannot use reorder reminders.",
  closed: "That reminder is already closed. The list has been reloaded.",
  invalid: "Choose a snooze date from tomorrow up to 180 days ahead.",
  unknown: "The change could not be confirmed. Reload the list and check.",
};

const formatDay = (value: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(value));

const CORE_CLIENT = defaultCoreRpcClient();

/** Customers who usually would have ordered again by now. Nothing is sent to the customer from here. */
export default function ReorderRemindersPanel({ client = CORE_CLIENT }: { client?: CoreRpcClient }) {
  const [reminders, setReminders] = useState<ReorderReminder[] | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  // Only the newest read may update the list: an older answer that arrives late is out of date.
  const latestRead = useRef(0);
  const reload = useCallback(async () => {
    const read = ++latestRead.current;
    const result = await listReorderReminders(client);
    if (read !== latestRead.current) return;
    if (result.ok === false) {
      setReadError(result.failure === "unknown" ? "The reminders could not be read. Try again." : FAILURE[result.failure]);
      return;
    }
    setReadError(null);
    setReminders(result.value);
  }, [client]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const check = async () => {
    setBusy(true);
    const result = await refreshReorderReminders(client);
    setMessage(
      result.ok === false
        ? { text: FAILURE[result.failure], failed: true }
        : { text: `${result.value.opened} new, ${result.value.converted} closed because the customer ordered.`, failed: false },
    );
    await reload();
    setBusy(false);
  };

  const update = async (id: string, action: ReorderAction, note: string, snoozedUntil: string | null) => {
    setBusy(true);
    const result = await updateReorderReminder(client, { id, action, note, snoozedUntil });
    setMessage(result.ok === false ? { text: FAILURE[result.failure], failed: true } : { text: "Reminder updated.", failed: false });
    await reload();
    setBusy(false);
  };

  return (
    <section aria-labelledby="reorder-reminders-heading" className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="reorder-reminders-heading" className="text-base font-semibold">Reorder reminders</h2>
          <p className="text-xs text-muted-foreground">
            Customers with at least three orders whose usual gap has passed. Nothing is sent to them from here.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void check()}>Check for new reminders</Button>
      </div>
      {readError && <p role="alert" className="text-sm text-destructive">{readError}</p>}
      {message && <p role={message.failed ? "alert" : "status"} className={`text-sm ${message.failed ? "text-destructive" : "text-muted-foreground"}`}>{message.text}</p>}
      {!reminders && !readError && <p role="status" className="text-sm text-muted-foreground">Loading reminders…</p>}
      {!readError && reminders?.length === 0 && <p className="text-sm text-muted-foreground">No customer is due for a call.</p>}
      <ul className="divide-y divide-border">
        {reminders?.map((reminder) => (
          <ReminderRow key={reminder.id} reminder={reminder} busy={busy} onUpdate={update} />
        ))}
      </ul>
    </section>
  );
}

interface RowProps {
  reminder: ReorderReminder;
  busy: boolean;
  onUpdate: (id: string, action: ReorderAction, note: string, snoozedUntil: string | null) => Promise<void>;
}

function ReminderRow({ reminder, busy, onUpdate }: RowProps) {
  const [note, setNote] = useState("");
  const [snoozeDate, setSnoozeDate] = useState("");
  const act = (action: ReorderAction) => void onUpdate(reminder.id, action, note, snoozeDate || null);

  return (
    <li className="space-y-2 py-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="font-medium">{reminder.companyName}</p>
        <p className="text-xs text-muted-foreground">
          {reminder.status === "snoozed" && reminder.snoozedUntil
            ? `Snoozed until ${formatDay(reminder.snoozedUntil)}`
            : `${reminder.status === "contacted" ? "Contacted, " : ""}expected ${formatDay(reminder.expectedOn)}`}
        </p>
      </div>
      <p className="text-xs text-muted-foreground">
        Last order {reminder.lastOrderNumber ?? "not numbered"}
        {reminder.lastOrderAt ? ` on ${formatDay(reminder.lastOrderAt)}` : ""}
        {reminder.salesExecName ? ` · ${reminder.salesExecName}` : ""}
      </p>
      {reminder.notes && <p className="whitespace-pre-wrap break-words text-xs">Note: {reminder.notes}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label={`Note for ${reminder.companyName}`} placeholder="Note (optional)" className="h-9 max-w-xs" maxLength={1000}
          value={note} disabled={busy} onChange={(event) => { setNote(event.target.value); }} />
        <Button type="button" size="sm" disabled={busy} onClick={() => { act("contacted"); }}>Mark contacted</Button>
        <Input type="date" aria-label={`Snooze ${reminder.companyName} until`} className="h-9 w-40" value={snoozeDate}
          disabled={busy} onChange={(event) => { setSnoozeDate(event.target.value); }} />
        <Button type="button" size="sm" variant="outline" disabled={busy || !snoozeDate} onClick={() => { act("snoozed"); }}>Snooze</Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { act("dismissed"); }}>Dismiss</Button>
      </div>
    </li>
  );
}
