import { describe, expect, it } from "vitest";
import { conversationTitle, potentialOrderNextStep } from "@/components/whatsapp/operatorInboxUtils";

describe("operator inbox wording", () => {
  it("heads a conversation with the number when the sender has no name", () => {
    expect(conversationTitle({ customer_name: "Unknown", phone_number: "919000000001" })).toBe("919000000001");
    expect(conversationTitle({ customer_name: " Anita ", phone_number: "919000000001" })).toBe("Anita");
    expect(conversationTitle({ customer_name: null, phone_number: null })).toBe("Unknown sender");
  });

  it("says a known next step in plain words and never drops an unknown one", () => {
    expect(potentialOrderNextStep("HUMAN_INTERPRETATION")).toBe("read the message yourself, the AI could not settle it");
    expect(potentialOrderNextStep("SOMETHING_NEW")).toBe("something new");
  });
});
