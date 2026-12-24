import { describe, expect, it } from "vitest";
import { buildTallyBridgeV1Csv, type TallyBridgeV1ExportData } from "../tallyExportV1";

const PRODUCT_ID = "p-1";
const ITEM_ID = "item-1";

/** The catalogue price moved after the order: 900 per kg today against 700 on the issued invoice. */
function exportData(overrides: Partial<TallyBridgeV1ExportData> = {}): TallyBridgeV1ExportData {
  return {
    order: { id: "order-1", status: "dispatched", final_invoice_url: null, sales_order_value: 7350 },
    company: { business_name: "Test Sweets", gst_number: null },
    dispatches: [
      {
        dispatch: {
          id: "dispatch-1",
          dispatch_date: "2026-12-20",
          dispatch_number: "D-1",
          is_partial: false,
          transporter_name: null,
          tracking_number: null,
        },
        packingLines: [{ id: "pl-1", product_id: PRODUCT_ID, order_item_id: ITEM_ID, packed_quantity: 10 }],
      },
    ],
    productsById: new Map([
      [PRODUCT_ID, { id: PRODUCT_ID, name: "Test tray", uom: "kg", price_b2b: 900, avg_weight_per_pack: 1, gst_percentage: 5 }],
    ]),
    invoiceLinesByOrderItemId: new Map([
      [ITEM_ID, { quantity: 10, uom: "Tray", taxableValue: 7000, taxAmount: 350, gstRate: 5 }],
    ]),
    ...overrides,
  };
}

function firstRow(csv: string): Record<string, string> {
  const [header, row] = csv.split("\r\n").map((line) => line.split(","));
  return Object.fromEntries(header.map((name, index) => [name, row.at(index) ?? ""]));
}

function build(data: TallyBridgeV1ExportData) {
  const result = buildTallyBridgeV1Csv(data);
  if (result.ok === false) throw new Error(result.error);
  return result;
}

describe("buildTallyBridgeV1Csv", () => {
  it("exports the issued invoice amounts, not today's catalogue price", () => {
    expect(firstRow(build(exportData()).csv)).toMatchObject({
      uom: "Tray",
      quantity_this_leg: "10",
      rate_per_unit: "700.00",
      taxable_value: "7000.00",
      gst_rate_pct: "5",
      gst_amount: "350.00",
      line_total_incl_tax: "7350.00",
    });
  });

  it("splits the invoiced amount across partial dispatch legs without losing a paisa", () => {
    const base = exportData();
    const [leg] = base.dispatches;
    const legs = [1, 2, 3].map((n) => ({
      dispatch: { ...leg.dispatch, id: `dispatch-${n}` },
      packingLines: [{ id: `pl-${n}`, product_id: PRODUCT_ID, order_item_id: ITEM_ID, packed_quantity: 1 }],
    }));
    const invoiceLinesByOrderItemId = new Map([
      [ITEM_ID, { quantity: 3, uom: "Tray", taxableValue: 100, taxAmount: 5, gstRate: 5 }],
    ]);
    const { csv } = build(exportData({ dispatches: legs, invoiceLinesByOrderItemId }));
    const rows = csv.split("\r\n").slice(1).map((line) => line.split(","));
    const taxable = csv.split("\r\n")[0].split(",").indexOf("taxable_value");
    expect(rows.map((row) => row.at(taxable))).toEqual(["33.33", "33.34", "33.33"]);
  });

  it("refuses a line that has no issued invoice amount instead of estimating it", () => {
    const result = buildTallyBridgeV1Csv(exportData({ invoiceLinesByOrderItemId: new Map() }));
    expect(result.ok).toBe(false);
    expect(result.warnings.join(" ")).toContain("no issued final invoice line");
  });

  it("does not mistake a decimal rounding remainder for over-packing", () => {
    const data = exportData({
      invoiceLinesByOrderItemId: new Map([
        [ITEM_ID, { quantity: 0.3, uom: "kg", taxableValue: 300, taxAmount: 15, gstRate: 5 }],
      ]),
    });
    data.dispatches[0].packingLines = [0.1, 0.2].map((packed_quantity, index) => ({
      id: `pl-${index}`, product_id: PRODUCT_ID, order_item_id: ITEM_ID, packed_quantity,
    }));
    expect(build(data).csv.split("\r\n")).toHaveLength(3);
  });

  it("refuses to export more units than were invoiced", () => {
    const data = exportData();
    data.dispatches[0].packingLines[0].packed_quantity = 11;
    const result = buildTallyBridgeV1Csv(data);
    expect(result.ok).toBe(false);
    expect(result.warnings.join(" ")).toContain("more than the invoiced quantity");
  });
});
