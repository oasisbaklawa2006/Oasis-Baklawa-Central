const PROVIDER_ID = /\s*[([]?\s*wamid\.[A-Za-z0-9+/=_-]+\s*[)\]]?/g;
const ERROR_CODE = /\s*(?:·\s*)?\bMEDIA_DOWNLOAD_\d{3}\b/g;

/** AI notes can quote WhatsApp's internal message ids and download codes. Staff cannot act on either. */
export function plainAiText(text: string): string {
  return text
    .replace(PROVIDER_ID, "")
    .replace(ERROR_CODE, "")
    .replace(/(?:\s*·\s*)+(?=$|[.,;:])/g, "")
    .replace(/(?:\s*·\s*){2,}/g, " · ")
    .replace(/^\s*·\s*|\s*·\s*$/g, "")
    .trim();
}
