import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OutletBooking from "@/pages/OutletBooking";
import { actionKeys, bookingSummary, parseQty, type Booking } from "@/lib/outlet3pgs/outletBooking";
import { getRoleDestination, isStaffRole } from "@/lib/auth-routing";
import { isThreePgsLinkRefused } from "@/lib/threePgsMenu";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));
vi.mock("@/utils/authSession", () => ({ signOutAndClearSession: vi.fn() }));

const own = { outlet_code: "saket", outlet_name: "Select Citywalk, Saket", is_store_operator: false, can_assign_logins: false };
const item = { product_id: "p1", sku: "BOX-1", product_name: "Gift box", available_qty: 4 };
const booking: Booking = {
  reservation_id: "r1", outlet_code: "saket", outlet_name: "Saket", product_id: "p1", sku: "BOX-1", product_name: "Gift box",
  requested_qty: 6, held_qty: 1, sent_qty: 3, cancelled_qty: 0, waiting_qty: 2, status: "partially_reserved",
  booked_at: "2027-01-01T10:00:00Z", unconfirmed: [{ issue_id: "i1", qty: 3 }],
};
let answers: Record<string, { data: unknown; error: { message: string } | null }>;
const ok = (data: unknown) => ({ data, error: null });
const show = () => render(<MemoryRouter><OutletBooking /></MemoryRouter>);
const calls = (name: string) => rpc.mock.calls.filter(([called]) => called === name).map(([, args]) => args);

beforeEach(() => {
  rpc.mockReset();
  answers = {
    outlet_3pgs_context_v1: ok(own), outlet_3pgs_items_v1: ok([item]), list_outlet_3pgs_bookings_v1: ok([booking]),
    book_outlet_3pgs_v1: ok({}), cancel_outlet_3pgs_booking_v1: ok({}), confirm_outlet_3pgs_receipt_v1: ok({}),
  };
  rpc.mockImplementation((name: string) => Promise.resolve(new Map(Object.entries(answers)).get(name)));
});

describe("outlet booking screen", () => {
  it("books the typed quantity and keeps the same key when a failed request is retried", async () => {
    answers.book_outlet_3pgs_v1 = { data: null, error: { message: "Network lost" } };
    show();
    fireEvent.change(await screen.findByLabelText("Quantity of Gift box"), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Book" }));
    await waitFor(() => expect(calls("book_outlet_3pgs_v1")).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Book" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Book" }));
    await waitFor(() => expect(calls("book_outlet_3pgs_v1")).toHaveLength(2));
    const [first, second] = calls("book_outlet_3pgs_v1");
    expect(first).toMatchObject({ p_product_id: "p1", p_sku: "BOX-1", p_qty: 6 });
    expect(second.p_correlation_id).toBe(first.p_correlation_id);
  });

  it("asks twice before cancelling and records what arrived", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(calls("cancel_outlet_3pgs_booking_v1")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Tap again to cancel" }));
    await waitFor(() => expect(calls("cancel_outlet_3pgs_booking_v1")).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Confirm" })).toBeEnabled());
    fireEvent.change(screen.getByLabelText("Quantity received of Gift box"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(calls("confirm_outlet_3pgs_receipt_v1")[0]).toMatchObject({ p_issue_id: "i1", p_received_qty: 2 }));
  });

  it("says so when the login has no outlet, and never asks for stock", async () => {
    answers.outlet_3pgs_context_v1 = ok({ ...own, outlet_code: null, outlet_name: null });
    show();
    expect(await screen.findByText(/not linked to an outlet/)).toBeInTheDocument();
    expect(calls("outlet_3pgs_items_v1")).toHaveLength(0);
  });

  it("shows a failed read as an error, not as an empty store", async () => {
    answers.outlet_3pgs_items_v1 = { data: null, error: { message: "Could not reach the server" } };
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reach the server");
    expect(screen.queryByText(/no stock recorded/)).not.toBeInTheDocument();
  });
});

describe("outlet rules", () => {
  it("lands the outlet role on its own screen and keeps it off the store's list", () => {
    expect(getRoleDestination("outlet_manager")).toBe("/outlet");
    expect(isStaffRole("outlet_manager")).toBe(true);
    expect(isThreePgsLinkRefused("/admin/3pgs-outlet-bookings", "outlet_manager")).toBe(true);
    expect(isThreePgsLinkRefused("/admin/3pgs-outlet-bookings", "store_3rd_party")).toBe(false);
  });

  it("takes only usable quantities", () => {
    expect([parseQty("2.5"), parseQty(""), parseQty("0"), parseQty("-1"), parseQty("x"), parseQty("4", { max: 3 })])
      .toEqual([2.5, null, null, null, null, null]);
    expect(parseQty("0", { max: 3, allowZero: true })).toBe(0);
  });

  it("reuses a key until the action succeeds", () => {
    const keys = actionKeys();
    const first = keys.for("send:r1:2");
    expect(keys.for("send:r1:2")).toBe(first);
    keys.done("send:r1:2");
    expect(keys.for("send:r1:2")).not.toBe(first);
    expect(bookingSummary(booking)).toBe("Asked 6 · held 1 · waiting 2 · sent 3");
  });
});
