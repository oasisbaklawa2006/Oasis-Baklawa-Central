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

  it.each([undefined, "not-a-number", "1"])(
    "accepts a valid PDF with unreliable Content-Length (%s)",
    async (length) => {
      const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
      const headers = new Headers({ "content-type": "application/pdf" });
      if (length !== undefined) headers.set("content-length", length);
      const fetchImpl = vi.fn(async () => new Response(pdf, { headers }));
      const blob = await fetchAuthenticatedBuyerDocumentPdf(
        GRANT, BACKEND, "pk", "token", fetchImpl,
      );
      expect(blob.size).toBe(pdf.byteLength);
      expect(blob.type).toBe("application/pdf");
    },
  );

  it.each([undefined, "not-a-number", "1"])(
    "cancels an oversized stream despite unreliable Content-Length (%s)",
    async (length) => {
      const cancel = vi.fn();
      const chunk = new Uint8Array(1024 * 1024);
      const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
        controller.enqueue(chunk);
      });
      const body = new ReadableStream({ pull, cancel }, { highWaterMark: 0 });
      const headers = new Headers({ "content-type": "application/pdf" });
      if (length !== undefined) headers.set("content-length", length);
      const fetchImpl = vi.fn(async () => new Response(body, { headers }));
      await expect(
        fetchAuthenticatedBuyerDocumentPdf(GRANT, BACKEND, "pk", "token", fetchImpl),
      ).rejects.toThrow("invalid_document_size");
      expect(pull).toHaveBeenCalledTimes(21);
      expect(cancel).toHaveBeenCalledOnce();
    },
  );

  it("accepts exactly 20 MiB", async () => {
    const size = 20 * 1024 * 1024;
    const fetchImpl = vi.fn(async () =>
      new Response(new Uint8Array(size), {
        headers: { "content-type": "application/pdf" },
      }),
    );
    const blob = await fetchAuthenticatedBuyerDocumentPdf(
      GRANT, BACKEND, "pk", "token", fetchImpl,
    );
    expect(blob.size).toBe(size);
  });

  it("rejects empty bodies and declared oversized content", async () => {
    const empty = vi.fn(async () =>
      new Response(null, { headers: { "content-type": "application/pdf" } }),
    );
    await expect(
      fetchAuthenticatedBuyerDocumentPdf(GRANT, BACKEND, "pk", "token", empty),
    ).rejects.toThrow("invalid_document_size");
    const cancel = vi.fn();
    const body = new ReadableStream({ cancel }, { highWaterMark: 0 });
    const oversized = vi.fn(async () =>
      new Response(body, {
        headers: {
          "content-type": "application/pdf",
          "content-length": String(20 * 1024 * 1024 + 1),
        },
      }),
    );
    await expect(
      fetchAuthenticatedBuyerDocumentPdf(GRANT, BACKEND, "pk", "token", oversized),
    ).rejects.toThrow("document_too_large");
    expect(cancel).toHaveBeenCalledOnce();
  });

});
