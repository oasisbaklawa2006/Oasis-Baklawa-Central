import { describe, expect, it, vi } from "vitest";
import {
  fetchAuthenticatedBuyerDocumentPdf,
  isApprovedBuyerDocumentDownloadGrantUrl,
  resolveBuyerDocumentDownloadGrantUrl,
} from "../buyerDocumentDownloadGrant";

const BACKEND = "https://abcdefghijklmnopqrst.supabase.co";
const GRANT =
  "/storage/v1/object/authenticated/final-invoices/company-1/invoice-1.pdf";

describe("buyerDocumentDownloadGrant", () => {
  it("accepts only governed relative authenticated routes", () => {
    expect(isApprovedBuyerDocumentDownloadGrantUrl(GRANT)).toBe(true);
    expect(isApprovedBuyerDocumentDownloadGrantUrl("https://evil.example/x.pdf")).toBe(false);
    expect(
      isApprovedBuyerDocumentDownloadGrantUrl(
        "/storage/v1/object/authenticated/final-invoices/../escape.pdf",
      ),
    ).toBe(false);
  });

  it("resolves grants against the verified backend origin", () => {
    expect(resolveBuyerDocumentDownloadGrantUrl(GRANT, BACKEND)).toBe(
      `${BACKEND}${GRANT}`,
    );
  });

  it("uses redirect error and rejects redirecting responses", async () => {
    const fetchImpl = vi.fn(async (_url, init?: RequestInit) => {
      expect(init?.redirect).toBe("error");
      return new Response(null, { status: 302, headers: { location: "/elsewhere" } });
    });
    await expect(
      fetchAuthenticatedBuyerDocumentPdf(GRANT, BACKEND, "pk", "token", fetchImpl),
    ).rejects.toThrow("document_download_rejected");
  });

  it("returns application/pdf blobs within the Buyer size cap", async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    const fetchImpl = vi.fn(async () =>
      new Response(pdf, {
        status: 200,
        headers: { "content-type": "application/pdf", "content-length": String(pdf.byteLength) },
      }),
    );
    const blob = await fetchAuthenticatedBuyerDocumentPdf(
      GRANT,
      BACKEND,
      "pk",
      "token",
      fetchImpl,
    );
    expect(blob.type).toBe("application/pdf");
    expect(blob.size).toBe(pdf.byteLength);
  });
});