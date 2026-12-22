/** Core returns a relative authenticated Storage route, never a public URL. */
const DOCUMENT_ROUTE =
  /^\/storage\/v1\/object\/authenticated\/(final-invoices|proforma-invoices)\/([A-Za-z0-9][A-Za-z0-9._/-]*)$/;

export function isApprovedBuyerDocumentDownloadGrantUrl(route: string): boolean {
  if (typeof route !== "string" || !DOCUMENT_ROUTE.test(route)) return false;
  const path = route.slice("/storage/v1/object/authenticated/".length);
  return !path.includes("..") && !path.includes("//") && !path.endsWith("/");
}

export function resolveBuyerDocumentDownloadGrantUrl(route: string, backend: string): string {
  if (
    !isApprovedBuyerDocumentDownloadGrantUrl(route) ||
    !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(backend)
  ) {
    throw new Error("invalid_document_grant");
  }
  return new URL(route, backend).toString();
}

export type BuyerDocumentGrantFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

/** Browser fetch rejects redirects before making a request to their destination. */
export async function fetchAuthenticatedBuyerDocumentPdf(
  route: string,
  backend: string,
  publicKey: string,
  accessToken: string,
  fetchImpl: BuyerDocumentGrantFetch = fetch,
): Promise<Blob> {
  const url = resolveBuyerDocumentDownloadGrantUrl(route, backend);
  if (!publicKey || !accessToken) throw new Error("missing_document_session");
  const response = await fetchImpl(url, {
    method: "GET",
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    headers: { apikey: publicKey, Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok || response.redirected || (response.url && response.url !== url)) {
    throw new Error("document_download_rejected");
  }
  const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (mime !== "application/pdf") throw new Error("document_not_pdf");
  const length = Number(response.headers.get("content-length"));
  const maxBytes = 20 * 1024 * 1024;
  if (length > maxBytes) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error("document_too_large");
  }
  // A missing, malformed or understated Content-Length cannot bypass the cap.
  if (!response.body) throw new Error("invalid_document_size");
  const reader = response.body.getReader();
  // Geometric growth also bounds allocation overhead for tiny streamed chunks.
  let buffer = new Uint8Array(0);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > maxBytes - size) {
        // Do not retain the overflowing chunk or wait for cancellation to settle.
        void reader.cancel().catch(() => undefined);
        throw new Error("invalid_document_size");
      }
      const required = size + value.byteLength;
      if (required > buffer.byteLength) {
        const capacity = Math.min(maxBytes, Math.max(required, 64 * 1024, buffer.byteLength * 2));
        const expanded = new Uint8Array(capacity);
        expanded.set(buffer.subarray(0, size));
        buffer = expanded;
      }
      buffer.set(value, size);
      size = required;
    }
  } finally {
    reader.releaseLock();
  }
  if (!size) throw new Error("invalid_document_size");
  return new Blob([buffer.subarray(0, size)], {
    type: response.headers.get("content-type") ?? "application/pdf",
  });
}
