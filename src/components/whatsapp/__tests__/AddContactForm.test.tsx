import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddContactForm } from "../AddContactForm";

const { save, confirm, search } = vi.hoisted(() => ({ save: vi.fn(), confirm: vi.fn(), search: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/wa-governance/companyContacts", () => ({ saveWhatsAppCompanyContact: save }));
vi.mock("@/lib/wa-governance/caseDecisionDesk", () => ({ confirmWhatsAppCaseIdentity: confirm, searchWhatsAppB2BCompanies: search }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("AddContactForm", () => {
  it("saves the contact and confirms the case without opening any commercial details", async () => {
    search.mockResolvedValue([{ id: "co1", business_name: "Sample Sweets" }]);
    const onSaved = vi.fn().mockResolvedValue(undefined);
    render(<AddContactForm caseId="case1" packetId="pk1" onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Asha" } });
    fireEvent.change(screen.getByPlaceholderText("Name, phone or GST"), { target: { value: "Sample" } });
    fireEvent.click(screen.getByText("Search"));
    fireEvent.click(await screen.findByText("Sample Sweets"));
    fireEvent.click(screen.getByText("Save contact"));
    await waitFor(() => { expect(onSaved).toHaveBeenCalled(); });
    expect(save).toHaveBeenCalledWith({}, { packetId: "pk1", companyId: "co1", contactName: "Asha" });
    expect(confirm).toHaveBeenCalledWith({}, expect.objectContaining({ disclosureScope: [], mayConfirmCommercialScope: false }));
  });

  it("says the contact was saved when only the case confirmation fails", async () => {
    search.mockResolvedValue([{ id: "co1", business_name: "Sample Sweets" }]);
    save.mockResolvedValue(undefined);
    confirm.mockRejectedValue(new Error("Case is locked"));
    render(<AddContactForm caseId="case1" packetId="pk1" onSaved={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Asha" } });
    fireEvent.change(screen.getByPlaceholderText("Name, phone or GST"), { target: { value: "Sample" } });
    fireEvent.click(screen.getByText("Search"));
    fireEvent.click(await screen.findByText("Sample Sweets"));
    fireEvent.click(screen.getByText("Save contact"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Contact saved, but this case was not confirmed: Case is locked");
  });
});
