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
  if (length > maxBytes) throw new Error("document_too_large");
  const blob = await response.blob();
  if (!blob.size || blob.size > maxBytes) throw new Error("invalid_document_size");
  return blob;
}