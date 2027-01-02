import { describe, expect, it } from "vitest";
import { customerRowsFromSheet, pickCustomerSheet } from "./customerUpload";

describe("customer list upload", () => {
  it("finds the heading row below Tally's company details", () => {
    const rows = customerRowsFromSheet([
      ["TCF CHOCOLATES AND GIFTS PVT LTD"],
      ["Sl No.", "Particulars", "Address", "GSTIN/UIN", "Mobile  No"],
      ["1", "123 PLY", "Delhi", "07AAJPG3357P1Z9", 9818311080],
      ["2", "", "", "", ""],
    ]);
    expect(rows).toEqual([
      { name: "123 PLY", mobile: "9818311080", gstin: "07AAJPG3357P1Z9", address: "Delhi", registration_type: "" },
    ]);
  });

  it("returns nothing when there is no customer table", () => {
    expect(customerRowsFromSheet([["Item", "Rate"], ["Baklawa", 100]])).toEqual([]);
  });

  it("prefers the clean sheet", () => {
    expect(pickCustomerSheet(["Summary", "Ready to load"])).toBe("Ready to load");
    expect(pickCustomerSheet(["Sheet1"])).toBe("Sheet1");
  });
});
