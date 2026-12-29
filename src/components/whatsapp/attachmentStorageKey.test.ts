import { describe, expect, it } from "vitest";
import { attachmentStorageKey } from "./attachmentStorageKey";

describe("attachmentStorageKey", () => {
  it("takes the object key out of the recorded storage URL", () => {
    expect(
      attachmentStorageKey("https://x.supabase.co/storage/v1/object/public/whatsapp_attachments/0000000000/abc.jpg"),
    ).toBe("0000000000/abc.jpg");
  });

  it("accepts a bare key and refuses other links or nothing", () => {
    expect(attachmentStorageKey("0000000000/abc.pdf")).toBe("0000000000/abc.pdf");
    expect(attachmentStorageKey("https://lookaside.fbsbx.com/whatsapp_business/x")).toBeNull();
    expect(attachmentStorageKey("")).toBeNull();
    expect(attachmentStorageKey(null)).toBeNull();
  });
});
