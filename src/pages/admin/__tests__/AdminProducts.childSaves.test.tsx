import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminProducts from "../AdminProducts";

type Row = Record<string, unknown>;
type Op = "select" | "insert" | "update" | "upsert" | "delete";
type Call = { table: string; op: Op; payload?: unknown };
type Reply = { data: unknown; error: { message: string } | null };

/** In-memory PostgREST stand-in. `fail` can replace the reply to any request. */
const h = vi.hoisted(() => {
  const state = {
    tables: {} as Record<string, Array<Record<string, unknown>>>,
    calls: [] as Array<{ table: string; op: string; payload?: unknown }>,
    fail: (_call: { table: string; op: string; payload?: unknown }): unknown => undefined,
  };
  const from = (table: string) => {
    const call: { table: string; op: string; payload?: unknown } = { table, op: "select" };
    const tests: Array<(row: Record<string, unknown>) => boolean> = [];
    let single = false;
    let started: Promise<unknown> | undefined;
    const execute = () => {
      state.calls.push(call);
      const forced = state.fail(call);
      if (forced) return forced;
      const rows = (Reflect.get(state.tables, table) ?? []) as Array<Record<string, unknown>>;
      const matches = (row: Record<string, unknown>) => tests.every((test) => test(row));
      let data = rows.filter(matches);
      if (call.op === "update") data.forEach((row) => Object.assign(row, call.payload));
      if (call.op === "delete") Reflect.set(state.tables, table, rows.filter((row) => !matches(row)));
      if (call.op === "insert" || call.op === "upsert") {
        data = (call.payload as Array<Record<string, unknown>>).map((payload) => {
          const existing = rows.find((row) => row.id === payload.id && payload.id);
          if (existing) return Object.assign(existing, payload);
          const row = { id: `${table}-${rows.length + 1}`, ...payload };
          rows.push(row);
          return row;
        });
      }
      const copy = data.map((row) => ({ ...row }));
      return { data: single ? copy[0] ?? null : copy, error: null };
    };
    const builder: Record<string, unknown> = {
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        (started ??= Promise.resolve().then(execute)).then(resolve, reject),
      select: () => builder,
      order: () => builder,
      limit: () => builder,
      eq: (column: string, value: unknown) => (tests.push((row) => Reflect.get(row, column) === value), builder),
      in: (column: string, values: unknown[]) => (tests.push((row) => values.includes(Reflect.get(row, column))), builder),
      or: (expression: string) => {
        const parts = expression.split(",").map((part) => part.split(".eq."));
        tests.push((row) => parts.some(([column, value]) => Reflect.get(row, column) === value));
        return builder;
      },
      single: () => ((single = true), builder),
    };
    const write = (op: string) => (payload?: unknown) => {
      call.op = op;
      call.payload = payload;
      return builder;
    };
    Object.assign(builder, {
      insert: write("insert"), update: write("update"), upsert: write("upsert"), delete: write("delete"),
    });
    return builder;
  };
  return { state, from, toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), message: vi.fn() } };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: h.from } }));
vi.mock("sonner", () => ({ toast: h.toast }));

const product = (id: string, name: string): Row => ({
  id, name, sku: `SKU-${id}`, category: "Gifts & Hampers", production_department: "arabic_sweets",
  wholesale_price: 100, settlement_unit: "PCS", uom: "Piece", hsn_code: "19059090", gst_percentage: 18, is_active: true,
});
const component = (id: string, name: string, quantity: number): Row => ({
  id, product_id: "p1", component_product_id: null, component_name: name, quantity_per_unit: quantity,
  source_department: null, bom_type: "hamper_bom", waste_pct: 3,
});
const denied: Reply = { data: null, error: { message: "row-level security" } };

const writes = (table?: string) =>
  h.state.calls.filter((call) => call.op !== "select" && (!table || call.table === table)) as Call[];
const failOn = (table: string, op: Op, reply: Reply = denied) => {
  h.state.fail = (call) => (call.table === table && call.op === op ? reply : undefined);
};
const recipe = () => h.state.tables.product_bom;

beforeEach(() => {
  vi.clearAllMocks();
  h.state.calls = [];
  h.state.fail = () => undefined;
  h.state.tables = {
    products: [product("p1", "Pure Bliss")],
    product_bom: [component("c1", "Baklawa", 2), component("c2", "Ribbon", 1)],
    product_variants: [
      { id: "v1", product_id: "p9", basis_product_id: "p1", basis_sku: "SKU-p1", variant_key: "500g Box", sku: "SKU-500" },
    ],
    product_tags: [
      { id: "t1", tag_key: "new", tag_label: "New", is_active: true },
      { id: "t2", tag_key: "gift", tag_label: "Gift", is_active: true },
      { id: "t3", tag_key: "eid", tag_label: "Eid", is_active: true },
    ],
    product_tag_mapping: [
      { id: "m1", product_id: "p1", tag_id: "t1", manual_sort_index: 4 },
      { id: "m2", product_id: "p1", tag_id: "t2", manual_sort_index: 9 },
    ],
  };
});

const mount = async () => {
  render(<MemoryRouter><AdminProducts /></MemoryRouter>);
  await screen.findByRole("heading", { name: "Pure Bliss" });
};
const openProduct = async () => {
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  await screen.findByDisplayValue("Baklawa");
};
const setField = (name: string, value: string) => {
  fireEvent.change(document.querySelector(`[name="${name}"]`) as Element, { target: { value } });
};
const save = () => fireEvent.click(screen.getByRole("button", { name: /Save Changes|Publish Product/ }));
const setQuantity = (name: string, value: string) => {
  const input = screen.getByDisplayValue(name).closest(".grid")?.querySelector('[type="number"]');
  fireEvent.change(input as Element, { target: { value } });
};
const toggleRecipe = () => {
  fireEvent.click(screen.getByText("Enable BOM Blast").parentElement?.querySelector("button") as Element);
};
const addComponent = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: "Add Component" }));
  const inputs = screen.getAllByPlaceholderText("e.g. Pistachio Baklawa");
  fireEvent.focus(inputs[inputs.length - 1]);
  fireEvent.change(inputs[inputs.length - 1], { target: { value: name } });
};
const removeComponent = (name: string) => {
  fireEvent.click(screen.getByDisplayValue(name).closest(".grid")?.querySelector("button") as Element);
};

describe("AdminProducts recipe saves", () => {
  it.each(["product_bom", "product_variants"])("blocks editing when %s cannot be read, then recovers", async (table) => {
    await mount();
    failOn(table, "select");
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("row-level security");
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeDisabled();
    save();
    expect(writes()).toEqual([]);

    h.state.fail = () => undefined;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByDisplayValue("Baklawa");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeEnabled();
  });

  it("leaves the recipe and variants alone on a price-only edit", async () => {
    const before = structuredClone(recipe());
    await openProduct();
    setField("wholesale_price", "125");
    save();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Product saved successfully"));
    expect(writes().map((call) => call.table)).toEqual(["products"]);
    expect(h.state.tables.products[0].wholesale_price).toBe(125);
    expect(recipe()).toEqual(before);
  });

  it("updates only the changed column of the changed component", async () => {
    await openProduct();
    setQuantity("Baklawa", "5");
    save();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    expect(writes("product_bom")).toEqual([{ table: "product_bom", op: "update", payload: { quantity_per_unit: 5 } }]);
    expect(recipe()[0]).toMatchObject({ id: "c1", quantity_per_unit: 5, bom_type: "hamper_bom", waste_pct: 3 });
  });

  it("deletes nothing and keeps the edits when adding fails, then retries with the same row id", async () => {
    await openProduct();
    removeComponent("Ribbon");
    addComponent("Gift box");
    failOn("product_bom", "upsert");
    save();
    const message = "Product details saved. Recipe not saved: row-level security";
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(message));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(recipe().map((row) => row.id)).toEqual(["c1", "c2"]);
    expect(screen.getByDisplayValue("Gift box")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Ribbon")).not.toBeInTheDocument();

    h.state.fail = () => undefined;
    save();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    const sent = writes("product_bom").filter((call) => call.op === "upsert").map((call) => (call.payload as Row[])[0]);
    expect(sent).toHaveLength(2);
    expect(sent[1].id).toBe(sent[0].id);
    expect(sent[0].bom_type).toBe("hamper_bom");
    expect(recipe().map((row) => row.component_name)).toEqual(["Baklawa", "Gift box"]);
  });

  it("reports a refused removal, which the database signals only by returning no rows", async () => {
    await openProduct();
    removeComponent("Ribbon");
    failOn("product_bom", "delete", { data: [], error: null });
    save();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("Recipe not saved")));
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("says the recipe is partly saved when only a later step fails", async () => {
    await openProduct();
    setQuantity("Baklawa", "5");
    addComponent("Gift box");
    failOn("product_bom", "upsert");
    save();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("Recipe only partly saved")));
  });

  it("asks before switching the recipe off, and writes nothing when declined", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await openProduct();
    toggleRecipe();
    save();
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("2 component(s)"));
    expect(writes()).toEqual([]);
    confirm.mockReturnValue(true);
    save();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    expect(recipe()).toEqual([]);
    confirm.mockRestore();
  });

  it("creates one product when the first recipe save fails and is retried", async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: /Add New Product/ }));
    setField("name", "Panache 25-10");
    setField("category", "Gifts & Hampers");
    setField("wholesale_price", "50");
    setField("production_department", "arabic_sweets");
    setField("settlement_unit", "PCS");
    toggleRecipe();
    addComponent("Gift box");
    failOn("product_bom", "upsert");
    save();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("Recipe not saved")));
    h.state.fail = () => undefined;
    await waitFor(() => expect(screen.getByRole("button", { name: "Save Changes" })).toBeEnabled());
    save();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    expect(h.state.tables.products).toHaveLength(2);
    expect(recipe()).toHaveLength(3);
    expect(recipe()[2]).toMatchObject({ component_name: "Gift box", product_id: h.state.tables.products[1].id });
  });
});

describe("AdminProducts product writes", () => {
  it("reports an update that changed no rows", async () => {
    await openProduct();
    failOn("products", "update", { data: [], error: null });
    save();
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("Save failed: the database changed nothing")));
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(writes("product_bom")).toEqual([]);
  });

  it("reports a refused hide", async () => {
    await mount();
    failOn("products", "update", { data: [], error: null });
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("Pure Bliss was not changed")));
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("shows variants read-only and contains no variant write", async () => {
    await openProduct();
    expect(screen.getByText("500g Box")).toBeInTheDocument();
    expect(screen.getByText("SKU-500")).toBeInTheDocument();
    const source = readFileSync(join(__dirname, "../AdminProducts.tsx"), "utf8");
    expect(source).not.toContain("product_variants");
  });
});

describe("AdminProducts tag saves", () => {
  const openTags = async () => {
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Tags" }));
    await screen.findByText("Manage Tags");
  };

  it("writes only the difference and keeps the sort order of unchanged tags", async () => {
    await openTags();
    fireEvent.click(screen.getByRole("button", { name: "Gift" }));
    fireEvent.click(screen.getByRole("button", { name: "Eid" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Tags" }));
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Tags updated for Pure Bliss"));
    expect(writes().map((call) => call.op)).toEqual(["upsert", "delete"]);
    expect(h.state.tables.product_tag_mapping).toEqual([
      { id: "m1", product_id: "p1", tag_id: "t1", manual_sort_index: 4 },
      expect.objectContaining({ product_id: "p1", tag_id: "t3" }),
    ]);
  });

  it("keeps the dialog and selection when a tag save is refused", async () => {
    await openTags();
    failOn("product_tag_mapping", "upsert");
    fireEvent.click(screen.getByRole("button", { name: "Gift" }));
    fireEvent.click(screen.getByRole("button", { name: "Eid" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Tags" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Tags not saved: row-level security");
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(h.state.tables.product_tag_mapping).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Eid" }).className).toContain("text-white");
  });

  it("does not open the editor when the current tags cannot be read", async () => {
    await mount();
    failOn("product_tag_mapping", "select");
    fireEvent.click(screen.getByRole("button", { name: "Tags" }));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("could not be loaded")));
    expect(screen.queryByText("Manage Tags")).not.toBeInTheDocument();
  });
});
