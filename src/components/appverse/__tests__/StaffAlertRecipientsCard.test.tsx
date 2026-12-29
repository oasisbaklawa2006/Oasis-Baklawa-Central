import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import StaffAlertRecipientsCard from "../StaffAlertRecipientsCard";
import { toE164 } from "@/lib/core-contracts/staffAlertContract";

const ASHA = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  display_name: "Asha",
  phone_e164: "+919800000001",
  is_manager: false,
  duty_from: "09:00:00",
  duty_to: "18:00:00",
  active: true,
};

function client(rows: unknown[] = [ASHA], save: { data: unknown; error: unknown } = { data: ASHA.id, error: null }) {
  const rpc = vi.fn((name: string) =>
    Promise.resolve(name === "list_staff_alert_recipients_v1" ? { data: rows, error: null } : save),
  );
  return { rpc };
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const saves = (c: ReturnType<typeof client>) => c.rpc.mock.calls.filter(([name]) => name === "set_staff_alert_recipient_v1");

describe("toE164", () => {
  it("adds +91 to an Indian mobile number and refuses anything else", () => {
    expect(toE164("98000 00002")).toBe("+919800000002");
    expect(toE164("+971501234567")).toBe("+971501234567");
    expect(toE164("12345")).toBeNull();
    expect(toE164("919800000002")).toBeNull();
  });
});

describe("StaffAlertRecipientsCard", () => {
  it("adds a person with duty hours", async () => {
    const c = client([]);
    render(<StaffAlertRecipientsCard client={c as never} />);
    await screen.findByLabelText("Name");
    type("Name", "Ravi");
    type("WhatsApp number", "9800000002");
    type("Duty from", "20:00");
    type("Duty to", "08:00");
    fireEvent.click(screen.getByRole("button", { name: "Add person" }));
    await waitFor(() =>
      expect(c.rpc).toHaveBeenCalledWith("set_staff_alert_recipient_v1", {
        p_display_name: "Ravi",
        p_phone_e164: "+919800000002",
        p_is_manager: false,
        p_duty_from: "20:00",
        p_duty_to: "08:00",
        p_active: true,
      }),
    );
  });

  it("does not overwrite a listed number or save one duty hour", async () => {
    const c = client();
    render(<StaffAlertRecipientsCard client={c as never} />);
    await screen.findByText("Asha");
    type("Name", "Ravi");
    type("WhatsApp number", "9800000001");
    fireEvent.click(screen.getByRole("button", { name: "Add person" }));
    expect(screen.getByRole("alert")).toHaveTextContent("already listed for Asha");
    type("WhatsApp number", "9800000002");
    type("Duty from", "09:00");
    fireEvent.click(screen.getByRole("button", { name: "Add person" }));
    expect(screen.getByRole("alert")).toHaveTextContent("both duty hours");
    expect(saves(c)).toHaveLength(0);
  });

  it("pauses a person and reports a refused save", async () => {
    const c = client([ASHA], { data: null, error: { code: "42501", message: "STAFF_ALERT_FORBIDDEN" } });
    render(<StaffAlertRecipientsCard client={c as never} />);
    fireEvent.click(await screen.findByRole("button", { name: "Pause Asha" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Asha was not saved");
    expect(c.rpc).toHaveBeenCalledWith("set_staff_alert_recipient_v1", expect.objectContaining({ p_active: false, p_duty_from: "09:00" }));
  });

  it("says when Core does not have the function yet", async () => {
    const c = { rpc: vi.fn(() => Promise.resolve({ data: null, error: { code: "PGRST202", message: "" } })) };
    render(<StaffAlertRecipientsCard client={c as never} />);
    expect(await screen.findByText(/not available in this environment yet/i)).toBeInTheDocument();
  });
});
