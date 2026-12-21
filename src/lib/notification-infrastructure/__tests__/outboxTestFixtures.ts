import type { OutboxRow } from "../deliveryState";

/** Minimal Production-shaped outbox row for unit tests (post-PMR schema). */
export function outboxTestRow(
  overrides: Partial<OutboxRow> & Pick<OutboxRow, "id" | "message_body">,
): OutboxRow {
  return {
    attempt_count: 0,
    channel: "email",
    created_at: "2026-01-01T00:00:00Z",
    error_log: null,
    event_id: null,
    event_type: overrides.event_type ?? "test_event",
    idempotency_key: null,
    last_attempt_at: null,
    locked_at: null,
    locked_by: null,
    max_attempts: 5,
    next_attempt_at: "2026-01-01T00:00:00Z",
    priority: overrides.priority ?? "normal",
    provider_message_id: null,
    recipient_email: overrides.recipient_email ?? "a@example.com",
    recipient_phone: overrides.recipient_phone ?? null,
    sent_at: overrides.sent_at ?? null,
    source_application: "CENTRAL",
    status: overrides.status ?? "pending",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}