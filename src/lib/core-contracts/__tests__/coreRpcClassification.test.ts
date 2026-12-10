import { describe, expect, it } from "vitest";
import { isRpcUnavailable } from "../coreRpc";
import { describeAliasFailure } from "../productAliasContract";
import { describeTriageRecallFailure } from "../triageSnoozeContract";

describe("isRpcUnavailable", () => {
  it("treats a missing function as unavailable (PGRST202, 42883, does-not-exist messages)", () => {
    expect(isRpcUnavailable({ code: "PGRST202", message: "Could not find the function public.x" })).toBe(true);
    expect(isRpcUnavailable({ code: "42883", message: "function x() does not exist" })).toBe(true);
    expect(isRpcUnavailable({ message: "Could not find the function public.x in the schema cache" })).toBe(true);
  });

  it("does not treat a generic schema-cache outage as a missing function", () => {
    expect(
      isRpcUnavailable({ code: "PGRST002", message: "Could not query the database for the schema cache. Retrying." }),
    ).toBe(false);
  });
});

describe("unknown-outcome and refresh messages", () => {
  it("does not claim nothing changed when an alias save outcome is unknown", () => {
    const message = describeAliasFailure("unknown", "x");
    expect(message).toMatch(/could not be confirmed/);
    expect(message).not.toMatch(/Nothing was changed/);
  });

  it("describes a recall failure as a recall, not a save", () => {
    const unknownRecall = describeTriageRecallFailure("unknown");
    expect(unknownRecall).toMatch(/recall could not be confirmed/);
    expect(unknownRecall).not.toMatch(/remains snoozed|could not be brought back/);
    expect(describeTriageRecallFailure("refresh")).toMatch(/Brought back, but the snooze list could not refresh/);
  });
});
