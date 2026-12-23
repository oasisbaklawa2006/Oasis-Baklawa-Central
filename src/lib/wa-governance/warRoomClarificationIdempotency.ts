async function sha256Hex(value: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("Web Crypto SHA-256 is unavailable for clarification idempotency");
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Stable idempotency key for War Room governed clarification replies:
 * one key per suggestion + exact submitted text payload (retries reuse it).
 */
export async function buildWarRoomClarificationReplyIdempotencyKey(
  suggestionId: string,
  message: string,
): Promise<string> {
  const normalizedId = suggestionId.trim();
  const normalizedMessage = message.trim();
  if (!normalizedId) throw new Error("Suggestion id is required for clarification idempotency");
  if (!normalizedMessage) throw new Error("Clarification message is required for idempotency");
  const digest = await sha256Hex(`central:warroom:clarification:${normalizedId}:${normalizedMessage}`);
  return `central:wa-g16:clarification:${digest}`;
}