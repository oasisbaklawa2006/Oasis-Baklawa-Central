// No pattern here starts or ends with a repeated space: that shape backtracks badly on long input.
const PROVIDER_ID = /(?:[([])?wamid\.[A-Za-z0-9+/=_-]+[)\]]?/g;
const ERROR_CODE = /\bMEDIA_DOWNLOAD_\d{3}\b/g;

/** AI notes can quote WhatsApp's internal message ids and download codes. Staff cannot act on either. */
export function plainAiText(text: string): string {
  return text
    .replace(PROVIDER_ID, "")
    .replace(ERROR_CODE, "")
    .split("·")
    .map((part) => part.split(/\s+/).filter(Boolean).join(" "))
    .filter(Boolean)
    .join(" · ")
    .replaceAll(" .", ".")
    .replaceAll(" ,", ",");
}
