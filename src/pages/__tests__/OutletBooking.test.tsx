import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OutletBooking from "@/pages/OutletBooking";
import { actionKeys, bookingSummary, istDate, parseQty, type Booking } from "@/lib/outlet3pgs/outletBooking";
import { getRoleDestination, isStaffRole } from "@/lib/auth-routing";
import { isThreePgsLinkRefused } from "@/lib/threePgsMenu";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));
vi.mock("@/utils/authSession", () => ({ signOutAndClearSession: vi.fn() }));

const own = { outlet_code: "saket", outlet_name: "Select Citywalk, Saket", is_sales_booker: false, is_store_operator: false, can_assign_logins: false };
const item = { product_id: "p1", sku: "BOX-1", product_name: "Gift box", available_qty: 4, item_kind: "packing", supply_type: "replenishable", lead_time_days: 6, image_url: null };
const booking: Booking = {
  reservation_id: "r1", outlet_code: "saket", outlet_name: "Saket", product_id: "p1", sku: "BOX-1", product_name: "Gift box",
  requested_qty: 6, held_qty: 1, sent_qty: 3, cancelled_qty: 0, waiting_qty: 2, status: "partially_reserved",
  booked_at: "2027-01-01T10:00:00Z", unconfirmed: [{ issue_id: "i1", qty: 3 }],
  order_number: "SO-7", dispatch_date: "2099-01-05", note: null, requirement_status: "open", expected_at: null, is_mine: true,
};
let answers: Record<string, { data: unknown; error: { message: string } | null }>;
const ok = (data: unknown) => ({ data, error: null });
const fillOrder = (date = "2099-01-09") => {
  fireEvent.change(screen.getByLabelText("Order number"), { target: { value: " SO-1001 " } });
  fireEvent.change(screen.getByLabelText("Dispatch date"), { target: { value: date } });
};
const show = () => render(<MemoryRouter><OutletBooking /></MemoryRouter>);
const calls = (name: string) => rpc.mock.calls.filter(([called]) => called === name).map(([, args]) => args);

beforeEach(() => {
  rpc.mockReset();
  answers = {
    booking_3pgs_context_v1: ok(own), booking_3pgs_items_v1: ok([item]), list_3pgs_bookings_v1: ok([booking]),
    book_3pgs_stock_v1: ok({}), cancel_3pgs_booking_v1: ok({}), confirm_3pgs_receipt_v1: ok({}),
  };
  rpc.mockImplementation((name: string) => Promise.resolve(new Map(Object.entries(answers)).get(name)));
});

describe("outlet booking screen", () => {
  it("books the typed quantity and keeps the same key when a failed request is retried", async () => {
    answers.book_3pgs_stock_v1 = { data: null, error: { message: "Network lost" } };
    show();
    fireEvent.change(await screen.findByLabelText("Quantity of Gift box"), { target: { value: "6" } });
    expect(screen.getByRole("button", { name: "Book" })).toBeDisabled();
    fillOrder();
    fireEvent.click(screen.getByRole("button", { name: "Book" }));
    await waitFor(() => expect(calls("book_3pgs_stock_v1")).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Book" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Book" }));
    await waitFor(() => expect(calls("book_3pgs_stock_v1")).toHaveLength(2));
    const [first, second] = calls("book_3pgs_stock_v1");
    expect(first).toMatchObject({ p_product_id: "p1", p_sku: "BOX-1", p_qty: 6, p_order_number: "SO-1001", p_dispatch_date: "2099-01-09" });
    expect(second.p_correlation_id).toBe(first.p_correlation_id);
  });

  it("asks twice before cancelling and records what arrived", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(calls("cancel_3pgs_booking_v1")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Tap again to cancel" }));
    await waitFor(() => expect(calls("cancel_3pgs_booking_v1")).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Confirm" })).toBeEnabled());
    fireEvent.change(screen.getByLabelText("Quantity received of Gift box"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(calls("confirm_3pgs_receipt_v1")[0]).toMatchObject({ p_issue_id: "i1", p_received_qty: 2 }));
  });

  it("says so when the login has no outlet, and never asks for stock", async () => {
    answers.booking_3pgs_context_v1 = ok({ ...own, outlet_code: null, outlet_name: null });
    show();
    expect(await screen.findByText(/has to be linked to its outlet/)).toBeInTheDocument();
    expect(calls("booking_3pgs_items_v1")).toHaveLength(0);
  });

  it("shows a failed read as an error, not as an empty store", async () => {
    answers.booking_3pgs_items_v1 = { data: null, error: { message: "Could not reach the server" } };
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

describe("sales booking of packing material", () => {
  it("sends the date and note, and shows the requirement", async () => {
    answers.booking_3pgs_context_v1 = ok({ ...own, outlet_code: null, outlet_name: null, is_sales_booker: true });
    answers.booking_3pgs_items_v1 = ok([{ ...item, available_qty: 0 }]);
    show();
    expect(await screen.findByText(/Replenishable · none free · about 6 days/)).toBeInTheDocument();
    expect(screen.getByText(/Order SO-7 · dispatch 5 Jan · requirement raised/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to sales" })).toHaveAttribute("href", "/sales/dashboard");
    fireEvent.change(screen.getByLabelText("Quantity of Gift box"), { target: { value: "50" } });
    fillOrder();
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: " Wedding order " } });
    fireEvent.click(screen.getByRole("button", { name: "Book" }));
    await waitFor(() => expect(calls("book_3pgs_stock_v1")).toHaveLength(1));
    expect(calls("book_3pgs_stock_v1")[0]).toMatchObject({ p_qty: 50, p_order_number: "SO-1001", p_dispatch_date: "2099-01-09", p_note: "Wedding order" });
  });

  it("does not ask a sales manager to confirm someone else's delivery", async () => {
    answers.booking_3pgs_context_v1 = ok({ ...own, outlet_code: null, is_sales_booker: true });
    answers.list_3pgs_bookings_v1 = ok([{ ...booking, is_mine: false, outlet_name: "Sales: A colleague" }]);
    show();
    expect(await screen.findByText("Sales: A colleague")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm" })).not.toBeInTheDocument();
  });
});

describe("limited editions and lead time", () => {
  it("does not let a limited edition be asked for beyond what is free", async () => {
    answers.booking_3pgs_items_v1 = ok([{ ...item, supply_type: "limited", lead_time_days: null }]);
    show();
    fireEvent.change(await screen.findByLabelText("Quantity of Gift box"), { target: { value: "5" } });
    fillOrder();
    expect(screen.getByText(/Limited edition · 4 free/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Book" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Quantity of Gift box"), { target: { value: "4" } });
    expect(screen.getByRole("button", { name: "Book" })).toBeEnabled();
  });

  it("warns when a restock cannot arrive before dispatch, and refuses a past date", async () => {
    show();
    fireEvent.change(await screen.findByLabelText("Quantity of Gift box"), { target: { value: "9" } });
    fillOrder(istDate(2));
    expect(screen.getByRole("status")).toHaveTextContent("Restock may not arrive by the dispatch date: Gift box.");
    expect(screen.getByRole("button", { name: "Book" })).toBeEnabled();
    fillOrder(istDate(-1));
    expect(screen.getByRole("button", { name: "Book" })).toBeDisabled();
  });
});
