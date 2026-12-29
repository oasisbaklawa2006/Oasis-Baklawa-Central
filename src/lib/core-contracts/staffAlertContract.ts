import { callCoreRpc, errorHas, isRpcUnavailable, isUuid, type CoreRpcClient, type CoreRpcError } from "./coreRpc";

/**
 * Core migration 20261228100000 (staff alerts).
 * Who gets a WhatsApp alert for a new customer message, and when. ADMIN and SUPER_ADMIN only; Core decides.
 */
export interface StaffAlertRecipient {
  id: string;
  name: string;
  /** E.164, e.g. +919812345678. Core treats it as the identity of the row. */
  phone: string;
  isManager: boolean;
  /** "HH:MM" India time. Both null means always on duty; from after to spans midnight. */
  dutyFrom: string | null;
  dutyTo: string | null;
  active: boolean;
}

export type StaffAlertFailure = "unavailable" | "forbidden" | "invalid" | "unknown";
export type StaffAlertResult<T> = { ok: true; value: T } | { ok: false; failure: StaffAlertFailure };

/** Accepts a ten digit Indian mobile number or a full international number starting with +. */
export function toE164(input: string): string | null {
  const compact = input.replace(/[\s()-]/g, "");
  if (/^[6-9]\d{9}$/.test(compact)) return `+91${compact}`;
  return /^\+[1-9]\d{7,14}$/.test(compact) ? compact : null;
}

function classify(error: CoreRpcError): StaffAlertFailure {
  if (isRpcUnavailable(error)) return "unavailable";
  if (errorHas(error, "STAFF_ALERT_FORBIDDEN", "42501")) return "forbidden";
  // Check constraint violation: name, number or duty hours refused.
  if (error.code === "23514") return "invalid";
  return "unknown";
}

const toClock = (value: unknown): string | null => (typeof value === "string" ? value.slice(0, 5) : null);

function parseRecipient(raw: unknown): StaffAlertRecipient | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const { id, display_name: name, phone_e164: phone, is_manager: isManager, active } = row;
  if (!isUuid(id) || typeof name !== "string" || typeof phone !== "string") return null;
  if (typeof isManager !== "boolean" || typeof active !== "boolean") return null;
  return { id, name, phone, isManager, active, dutyFrom: toClock(row.duty_from), dutyTo: toClock(row.duty_to) };
}

export async function listStaffAlertRecipients(client: CoreRpcClient): Promise<StaffAlertResult<StaffAlertRecipient[]>> {
  const { data, error } = await callCoreRpc(client, "list_staff_alert_recipients_v1");
  if (error) return { ok: false, failure: classify(error) };
  const rows = Array.isArray(data) ? data.map(parseRecipient).filter((row) => row !== null) : [];
  // A dropped row would hide someone who is still being alerted.
  if (!Array.isArray(data) || rows.length !== data.length) return { ok: false, failure: "unknown" };
  return { ok: true, value: rows };
}

export async function saveStaffAlertRecipient(
  client: CoreRpcClient,
  recipient: Omit<StaffAlertRecipient, "id">,
): Promise<StaffAlertResult<null>> {
  const { error } = await callCoreRpc(client, "set_staff_alert_recipient_v1", {
    p_display_name: recipient.name,
    p_phone_e164: recipient.phone,
    p_is_manager: recipient.isManager,
    p_duty_from: recipient.dutyFrom,
    p_duty_to: recipient.dutyTo,
    p_active: recipient.active,
  });
  return error ? { ok: false, failure: classify(error) } : { ok: true, value: null };
}
