/**
 * Reads a customer list spreadsheet into the rows `import_customers_v1` takes.
 * Core decides what is added; this only finds the columns.
 */
export interface CustomerUploadRow {
  name: string;
  mobile: string;
  gstin: string;
  address: string;
  registration_type: string;
}

const HEADINGS: Record<keyof CustomerUploadRow, string[]> = {
  name: ["client name", "customer name", "particulars"],
  mobile: ["mobile", "mobile no", "mobile number"],
  gstin: ["gstin", "gstin/uin", "gst number"],
  address: ["address"],
  registration_type: ["registration type"],
};

const text = (cell: unknown): string =>
  typeof cell === "string" || typeof cell === "number" ? String(cell).trim() : "";

const heading = (cell: unknown): string => text(cell).toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "");

/** Tally exports carry company details above the table, so the heading row is searched for. */
export function customerRowsFromSheet(sheet: readonly (readonly unknown[])[]): CustomerUploadRow[] {
  const headerIndex = sheet.slice(0, 40).findIndex((row) => {
    const cells = row.map(heading);
    return HEADINGS.name.some((h) => cells.includes(h)) && HEADINGS.mobile.some((h) => cells.includes(h));
  });
  if (headerIndex < 0) return [];
  const header = sheet[headerIndex].map(heading);
  const column = (key: keyof CustomerUploadRow) => header.findIndex((cell) => HEADINGS[key].includes(cell));
  const at = {
    name: column("name"),
    mobile: column("mobile"),
    gstin: column("gstin"),
    address: column("address"),
    registration_type: column("registration_type"),
  };
  return sheet
    .slice(headerIndex + 1)
    .map((row) => ({
      name: text(row[at.name]),
      mobile: text(row[at.mobile]),
      gstin: text(row[at.gstin]),
      address: text(row[at.address]),
      registration_type: text(row[at.registration_type]),
    }))
    .filter((row) => row.name !== "");
}

/** The cleaned list names its clean rows "Ready to load"; any other file uses its first sheet. */
export function pickCustomerSheet(sheetNames: readonly string[]): string | undefined {
  return sheetNames.find((name) => name.trim().toLowerCase() === "ready to load") ?? sheetNames[0];
}
