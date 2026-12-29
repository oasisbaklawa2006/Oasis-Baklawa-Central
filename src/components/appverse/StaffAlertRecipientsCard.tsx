import { useCallback, useEffect, useState, type FormEvent } from "react";
import { defaultCoreRpcClient, type CoreRpcClient } from "@/lib/core-contracts/coreRpc";
import {
  listStaffAlertRecipients,
  saveStaffAlertRecipient,
  toE164,
  type StaffAlertFailure,
  type StaffAlertRecipient,
} from "@/lib/core-contracts/staffAlertContract";

const READ_FAILURE: Record<StaffAlertFailure, string> = {
  unavailable: "Staff alerts are not available in this environment yet.",
  forbidden: "Only an admin can set who gets alerts.",
  invalid: "Alert numbers could not be read. Reload to retry.",
  unknown: "Alert numbers could not be read. Reload to retry.",
};

const CORE_CLIENT = defaultCoreRpcClient();
const EMPTY = { name: "", phone: "", isManager: false, dutyFrom: "", dutyTo: "" };
const FIELD = "mt-1 block min-h-10 w-full rounded-xl border border-border bg-background px-2 text-xs font-normal";
const BUTTON =
  "inline-flex min-h-10 items-center rounded-xl border border-border px-4 text-xs font-semibold hover:bg-muted disabled:opacity-50";

const hours = (row: StaffAlertRecipient) =>
  row.dutyFrom && row.dutyTo ? `${row.dutyFrom} to ${row.dutyTo}` : "All day";

/** Admins choose which staff numbers get a WhatsApp alert for new customer messages, and during which hours. */
export default function StaffAlertRecipientsCard({ client = CORE_CLIENT }: { client?: CoreRpcClient }) {
  const [rows, setRows] = useState<StaffAlertRecipient[]>([]);
  const [readFailure, setReadFailure] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<StaffAlertRecipient | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    const result = await listStaffAlertRecipients(client);
    if (result.ok === false) {
      setReadFailure(READ_FAILURE[result.failure]);
      return;
    }
    setReadFailure(null);
    setRows(result.value);
  }, [client]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const stopEditing = () => {
    setEditing(null);
    setForm(EMPTY);
  };

  const save = async (recipient: Omit<StaffAlertRecipient, "id">) => {
    setBusy(true);
    setWriteError(null);
    const result = await saveStaffAlertRecipient(client, recipient);
    if (result.ok === false) {
      setWriteError(
        result.failure === "invalid"
          ? `${recipient.name} was not saved: check the name, number and hours.`
          : `${recipient.name} was not saved. Try again.`,
      );
    }
    await reload();
    setBusy(false);
    return result.ok;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const name = form.name.trim();
    const phone = editing?.phone ?? toE164(form.phone);
    if (!name) {
      setWriteError("Enter a name.");
      return;
    }
    if (!phone) {
      setWriteError("Enter a 10 digit mobile number, or a full number starting with +.");
      return;
    }
    if (!form.dutyFrom !== !form.dutyTo) {
      setWriteError("Enter both duty hours, or leave both empty.");
      return;
    }
    // Saving an existing number would silently replace that person.
    const taken = !editing && rows.find((row) => row.phone === phone);
    if (taken) {
      setWriteError(`That number is already listed for ${taken.name}. Use Edit on that row.`);
      return;
    }
    const saved = await save({
      name,
      phone,
      isManager: form.isManager,
      dutyFrom: form.dutyFrom || null,
      dutyTo: form.dutyTo || null,
      active: editing?.active ?? true,
    });
    if (saved) stopEditing();
  };

  const edit = (row: StaffAlertRecipient) => {
    setWriteError(null);
    setEditing(row);
    setForm({
      name: row.name,
      phone: row.phone,
      isManager: row.isManager,
      dutyFrom: row.dutyFrom ?? "",
      dutyTo: row.dutyTo ?? "",
    });
  };

  return (
    <section className="rounded-2xl border border-border/80 bg-background p-4" aria-labelledby="staff-alerts-heading">
      <h2 id="staff-alerts-heading" className="text-sm font-semibold">
        WhatsApp staff alerts
      </h2>
      {readFailure ? (
        <p role="status" className="mt-1 text-xs text-muted-foreground">
          {readFailure}
        </p>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted-foreground">
            Staff on duty get an alert for a new customer message. Managers are also told when nobody takes it within 15
            minutes. Hours are India time; leave both empty for all day.
          </p>
          <ul className="mt-3 divide-y divide-border">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                <span>
                  <span className="font-semibold">{row.name}</span> · {row.phone} · {hours(row)}
                  {row.isManager ? " · Manager" : ""}
                  {row.active ? "" : " · Paused"}
                </span>
                <span className="flex gap-2">
                  <button type="button" className={BUTTON} disabled={busy} onClick={() => {
                      edit(row);
                    }} aria-label={`Edit ${row.name}`}>
                    Edit
                  </button>
                  <button
                    type="button"
                    className={BUTTON}
                    disabled={busy}
                    onClick={() => void save({ ...row, active: !row.active })}
                    aria-label={`${row.active ? "Pause" : "Resume"} ${row.name}`}
                  >
                    {row.active ? "Pause" : "Resume"}
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <form className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(event) => void submit(event)}>
            <label className="text-xs font-medium">
              Name
              <input className={FIELD} maxLength={80} value={form.name} onChange={(e) => {
                  setForm({ ...form, name: e.target.value });
                }} />
            </label>
            <label className="text-xs font-medium">
              WhatsApp number
              <input
                className={FIELD}
                inputMode="tel"
                value={form.phone}
                disabled={editing !== null}
                onChange={(e) => {
                  setForm({ ...form, phone: e.target.value });
                }}
              />
            </label>
            <label className="text-xs font-medium">
              Duty from
              <input type="time" className={FIELD} value={form.dutyFrom} onChange={(e) => {
                  setForm({ ...form, dutyFrom: e.target.value });
                }} />
            </label>
            <label className="text-xs font-medium">
              Duty to
              <input type="time" className={FIELD} value={form.dutyTo} onChange={(e) => {
                  setForm({ ...form, dutyTo: e.target.value });
                }} />
            </label>
            <label className="flex min-h-10 items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={form.isManager} onChange={(e) => {
                  setForm({ ...form, isManager: e.target.checked });
                }} />
              Manager
            </label>
            <span className="flex gap-2">
              <button type="submit" className={BUTTON} disabled={busy}>
                {editing ? "Save changes" : "Add person"}
              </button>
              {editing && (
                <button type="button" className={BUTTON} onClick={stopEditing}>
                  Cancel
                </button>
              )}
            </span>
          </form>
        </>
      )}
      {writeError && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {writeError}
        </p>
      )}
    </section>
  );
}
