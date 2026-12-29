const BUCKET_SEGMENT = "/whatsapp_attachments/";

/**
 * The webhook records a public-style URL, but the bucket is private, so that URL
 * never opens. Only the object key after the bucket name is usable.
 */
export function attachmentStorageKey(recorded: unknown): string | null {
  if (typeof recorded !== "string" || recorded === "") return null;
  const at = recorded.indexOf(BUCKET_SEGMENT);
  if (at === -1) return recorded.includes("://") ? null : recorded;
  const key = recorded.slice(at + BUCKET_SEGMENT.length).split("?")[0];
  return key === "" ? null : key;
}
