import { describe, expect, it } from "vitest";
import { plainAiText } from "./plainAiText";

describe("plainAiText", () => {
  it("drops WhatsApp message ids from a sentence", () => {
    expect(plainAiText("Image message (wamid.HBgMOTE5+Ab/c=) could not be processed.")).toBe(
      "Image message could not be processed.",
    );
  });

  it("drops id and download code lists after a sentence", () => {
    expect(
      plainAiText("Media processing failed. · wamid.HBgAAA · MEDIA_DOWNLOAD_401 · wamid.HBgBBB · MEDIA_DOWNLOAD_401"),
    ).toBe("Media processing failed.");
  });

  it("leaves ordinary words alone", () => {
    expect(plainAiText("2 kg midya pistachio · deliver Friday")).toBe("2 kg midya pistachio · deliver Friday");
  });
});
