import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  activeReplyBlock,
  definiteReplyRefusal,
  fetchWhatsAppReplyPolicy,
  recordWhatsAppContactConsent,
} from "../replyPolicy";
import { utcIso } from "../utcTimestamp";

const payload = {
  contact_id: "c1",
  opted_out: false,
  opted_out_at: null,
  window_expires_at: "2026-12-05T10:00:00+00:00",
  free_text_block: null,
};
const client = (result: unknown) => {
  const rpc = vi.fn().mockResolvedValue(result);
  return { rpc, supabase: { rpc } as unknown as SupabaseClient };
};
const httpError = (status: number, body: unknown) => ({
  message: "Edge Function returned a non-2xx status code",
  context: new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
});

describe("reply policy", () => {
  it("reads the policy and rejects an unexpected shape", async () => {
    const { supabase, rpc } = client({ data: payload, error: null });
    const policy = await fetchWhatsAppReplyPolicy(supabase, "c1");
    expect(rpc).toHaveBeenCalledWith("get_whatsapp_reply_policy_v1", { p_contact_id: "c1" });
    expect(policy).toMatchObject({ contactId: "c1", optedOut: false, freeTextBlock: null });
    await expect(fetchWhatsAppReplyPolicy(client({ data: {}, error: null }).supabase, "c1")).rejects.toThrow();
  });

  it("closes the window on time without waiting for the next refresh, and stays open when unknown", async () => {
    const policy = await fetchWhatsAppReplyPolicy(client({ data: payload, error: null }).supabase, "c1");
    expect(activeReplyBlock(policy, Date.parse("2026-12-05T09:59:00Z"))).toBeNull();
    expect(activeReplyBlock(policy, Date.parse("2026-12-05T10:00:00Z"))).toBe("WA_SERVICE_WINDOW_CLOSED");
    expect(activeReplyBlock({ ...policy, optedOut: true }, 0)).toBe("WA_CONTACT_OPTED_OUT");
    expect(activeReplyBlock(null)).toBeNull();
  });

  it("needs a reason to change consent and surfaces a refusal", async () => {
    const ok = client({ data: { ...payload, opted_out: true }, error: null });
    await expect(
      recordWhatsAppContactConsent(ok.supabase, { contactId: "c1", status: "OPTED_OUT", reason: " no " }),
    ).rejects.toThrow(/reason/);
    expect(ok.rpc).not.toHaveBeenCalled();
    await recordWhatsAppContactConsent(ok.supabase, { contactId: "c1", status: "OPTED_OUT", reason: " Asked by phone " });
    expect(ok.rpc).toHaveBeenCalledWith("record_whatsapp_contact_consent_v1", {
      p_contact_id: "c1",
      p_consent_status: "OPTED_OUT",
      p_reason: "Asked by phone",
    });
    await expect(
      recordWhatsAppContactConsent(client({ data: null, error: { message: "FORBIDDEN" } }).supabase, {
        contactId: "c1",
        status: "OPTED_IN",
        reason: "Agreed by phone",
      }),
    ).rejects.toThrow("FORBIDDEN");
  });
});

describe("definiteReplyRefusal", () => {
  it("recognises a Core policy refusal and a final provider rejection", async () => {
    expect(await definiteReplyRefusal(httpError(403, { error: "WA_SERVICE_WINDOW_CLOSED" }))).toMatch(/24-hour/);
    expect(await definiteReplyRefusal(httpError(403, { error: "WA_CONTACT_OPTED_OUT" }))).toMatch(/stop messaging/);
    expect(await definiteReplyRefusal(httpError(502, { error: "Provider rejected reply", status: "FAILED_FINAL" }))).toMatch(/not sent/);
  });

  it("leaves everything else unconfirmed so nobody resends", async () => {
    for (const error of [
      null,
      { message: "Failed to fetch" },
      httpError(403, { error: "TypeError: fetch failed" }),
      httpError(409, { error: "Reply already processing or not retryable" }),
      httpError(500, { error: "Unable to process operator reply" }),
      httpError(502, { error: "Provider rejected reply", status: "FAILED_RETRYABLE" }),
      httpError(502, "<html>"),
    ]) {
      expect(await definiteReplyRefusal(error)).toBeNull();
    }
  });
});

describe("utcIso", () => {
  it("marks offset-less database times as UTC and leaves others alone", () => {
    expect(utcIso("2026-12-04T10:00:00.123")).toBe("2026-12-04T10:00:00.123Z");
    expect(utcIso("2026-12-04 10:00:00")).toBe("2026-12-04T10:00:00Z");
    expect(utcIso("2026-12-04T10:00:00+05:30")).toBe("2026-12-04T10:00:00+05:30");
    expect(utcIso("2026-12-04T10:00:00Z")).toBe("2026-12-04T10:00:00Z");
    expect(utcIso(null)).toBeNull();
  });
});
