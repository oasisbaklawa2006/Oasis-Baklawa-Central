import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { assertMutationPersisted } from "@/lib/supabaseMutationGuard";
import {
  Loader2,
  Settings2,
  Calendar,
  LayoutGrid,
  CheckCircle2,
  PackageSearch,
  Zap,
  Wand2,
  RefreshCw,
} from "lucide-react";
import TopNavBar from "@/components/TopNavBar";
import { assertNotShadowWrite } from "@/lib/exception-governance";
import { blockLegacyPartialSplitMutation } from "@/lib/order-partial-fulfilment";

const DEPARTMENTS = ["Baklawa", "Chocolate", "Laddu", "Bakery", "Hampers", "Packaging Store"];

/** Aligns with FinanceReleaseBoard “Ready” tab — cleared payment, not yet in production. */
const FINANCE_READY_PAYMENT = ["verified_advance", "on_credit", "paid", "advance_paid"] as const;
const FINANCE_READY_ORDER_STATUS = ["submitted", "approved"] as const;

interface OpsOrderItem {
  id: string;
  product_id?: string;
  quantity: number;
  pack_size: string | null;
  carton_type: string | null;
  department: string | null;
  production_status: string | null;
  task_type?: string | null;
  actual_packed_qty: number | null;
  weight_kg: number | null;
  notes: string | null;
  products?: { name: string } | null;
  product?: { name: string } | null;
}

interface OpsOrder {
  id: string;
  status: string;
  created_at: string;
  requested_dispatch_date?: string | null;
  estimated_despatch_date?: string | null;
  admin_promised_date?: string | null;
  company_id?: string | null;
  company?: { business_name: string } | null;
  order_items?: OpsOrderItem[];
}

interface InventoryItem {
  id: string;
  name: string;
  stock: number;
}

interface ProductWithFactoryInventory {
  id: string;
  name: string;
  factory_inventory: { quantity: number | null }[] | null;
}

class StockStateUnknownError extends Error {
  constructor() {
    super("The stock change could not be confirmed. Check the current quantity before adjusting again.");
  }
}

/**
 * A write can be saved even though its response was lost. Reads the quantity back to tell the cases
 * apart: true if saved, false if not. Throws when the stored quantity matches neither.
 */
async function stockWriteLanded(productId: string, before: number | null | undefined, after: number): Promise<boolean> {
  const { data, error } = await supabase
    .from("factory_inventory")
    .select("quantity")
    .eq("product_id", productId)
    .maybeSingle();
  if (error) throw new StockStateUnknownError();
  const stored = data ? data.quantity : undefined;
  if (stored === after) return true;
  if (stored === before) return false;
  throw new StockStateUnknownError();
}

const AdminOperations = () => {
  const [activeTab, setActiveTab] = useState<"routing" | "store">("routing");

  const [orders, setOrders] = useState<OpsOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  /** Orders finance has cleared but status is still submitted/approved (upstream of this queue). */
  const [financeReadyCount, setFinanceReadyCount] = useState<number | null>(null);
  const [packedReadyCount, setPackedReadyCount] = useState<number | null>(null);

  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [adjustingProduct, setAdjustingProduct] = useState<InventoryItem | null>(null);
  /** Products whose last stock change could not be confirmed. Blocked until the quantity is read again. */
  const [unconfirmedStock, setUnconfirmedStock] = useState<ReadonlySet<string>>(new Set());
  const [checkingStockId, setCheckingStockId] = useState<string | null>(null);
  const [adjustAmount, setAdjustAmount] = useState<number | "">("");
  const [adjustReason, setAdjustReason] = useState<string>("excess_production");
  const [adjustNotes, setAdjustNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [taskType, setTaskType] = useState("standby");
  const [taskProduct, setTaskProduct] = useState("");
  const [taskQty, setTaskQty] = useState<number | "">("");
  const [taskDept, setTaskDept] = useState("");

  const fetchOpsData = async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent ?? false;
    if (silent) setIsRefreshing(true);
    else setLoading(true);

    const [orderRes, readyCountRes, packedCountRes] = await Promise.all([
      supabase
        .from("orders")
        .select(
          `
        id, status, created_at, requested_dispatch_date, estimated_despatch_date, admin_promised_date, company_id,
        company:companies(business_name),
        order_items (
          id, product_id, quantity, pack_size, carton_type, department, production_status, task_type,
          actual_packed_qty, weight_kg, notes,
          products ( name )
        )
      `,
        )
        .eq("status", "in_production")
        .order("created_at", { ascending: true }),
      supabase
        .from("orders")
        .select("id", { count: "exact", head: true })
        .in("status", [...FINANCE_READY_ORDER_STATUS])
        .in("payment_status", [...FINANCE_READY_PAYMENT]),
      supabase.from("orders").select("id", { count: "exact", head: true }).eq("status", "packed_ready"),
    ]);

    const { data: orderData, error } = orderRes;
    if (error) {
      toast.error("Failed to load routing data.");
    } else {
      setOrders((orderData as OpsOrder[]) || []);
    }

    setFinanceReadyCount(readyCountRes.error ? null : readyCountRes.count ?? 0);
    setPackedReadyCount(packedCountRes.error ? null : packedCountRes.count ?? 0);

    const { data: productData } = await supabase
      .from("products")
      .select("id, name, factory_inventory ( quantity )");

    if (productData) {
      const formattedInventory = (productData as ProductWithFactoryInventory[]).map((p) => ({
        id: p.id,
        name: p.name,
        stock: p.factory_inventory?.[0]?.quantity || 0,
      }));
      setInventory(formattedInventory);
    }

    if (silent) setIsRefreshing(false);
    else setLoading(false);
  };

  useEffect(() => {
    void fetchOpsData();
  }, []);

  const handleLegacyPartialSplitBlocked = (order: OpsOrder) => {
    const block = blockLegacyPartialSplitMutation("AdminOperations.autoFillFromReadyGoods");
    toast.error(block.message, {
      description: `Order ${order.id.slice(0, 8).toUpperCase()} — use governed reservation and production release workflows.`,
    });
  };

  const handleAssignDepartment = async (itemId: string, department: string) => {
    try {
      const result = await supabase
        .from("order_items")
        .update({ department: department, production_status: "pending" })
        .eq("id", itemId)
        .select("id");
      assertMutationPersisted("update", result, "Department");
      toast.success(`Item routed to ${department}`);
      void fetchOpsData({ silent: true });
    } catch {
      toast.error("Failed to assign department");
    }
  };

  const handleCheckStock = async (item: InventoryItem) => {
    setCheckingStockId(item.id);
    const { data, error } = await supabase
      .from("factory_inventory")
      .select("quantity")
      .eq("product_id", item.id)
      .maybeSingle();
    setCheckingStockId(null);
    if (error) {
      toast.error(`The current quantity of ${item.name} could not be read. Try again.`);
      return;
    }
    const stock = Number(data?.quantity ?? 0);
    setInventory((prev) => prev.map((p) => (p.id === item.id ? { ...p, stock } : p)));
    setUnconfirmedStock((prev) => new Set([...prev].filter((id) => id !== item.id)));
    toast.info(`${item.name}: ${stock} in stock now. Adjust only if your last change is missing.`);
  };

  const handleAdjustStock = async () => {
    if (!adjustingProduct || adjustAmount === "" || Number(adjustAmount) <= 0) return;
    if (adjustReason === "wastage" || adjustReason === "damage") {
      try {
        assertNotShadowWrite("factory_inventory", `${adjustReason} adjustment blocked`);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Wastage and damage must be recorded through governed production or inventory exception surfaces.",
        );
        return;
      }
    }
    setIsSubmitting(true);
    const amount = Number(adjustAmount);
    const isDeduction = adjustReason === "wastage" || adjustReason === "damage";
    const changeAmount = isDeduction ? -amount : amount;

    try {
      // Read the live quantity: the on-screen figure may be out of date.
      const { data: existingStock, error: readError } = await supabase
        .from("factory_inventory")
        .select("id, quantity")
        .eq("product_id", adjustingProduct.id)
        .maybeSingle();
      if (readError) throw readError;

      const newStockLevel = Number(existingStock?.quantity ?? 0) + changeAmount;
      if (newStockLevel < 0) throw new Error("Stock cannot fall below zero!");

      if (existingStock) {
        const update = supabase
          .from("factory_inventory")
          .update({ quantity: newStockLevel, last_updated: new Date().toISOString() })
          .eq("id", existingStock.id);
        // Only write over the quantity just read, so a concurrent change is never lost.
        const updated = await (existingStock.quantity === null
          ? update.is("quantity", null)
          : update.eq("quantity", existingStock.quantity)
        ).select("id");
        if (!updated.error && updated.data?.length === 0) {
          throw new Error("Stock changed while you were editing, or you do not have permission. Check the quantity and try again.");
        }
        if (updated.error && !(await stockWriteLanded(adjustingProduct.id, existingStock.quantity, newStockLevel))) {
          throw updated.error;
        }
      } else {
        const inserted = await supabase
          .from("factory_inventory")
          .insert({ product_id: adjustingProduct.id, quantity: newStockLevel })
          .select("id");
        if (inserted.error) {
          if (!(await stockWriteLanded(adjustingProduct.id, undefined, newStockLevel))) throw inserted.error;
        } else {
          assertMutationPersisted("insert", inserted, "Stock");
        }
      }

      const logged = await supabase
        .from("inventory_adjustments")
        .insert({
          product_id: adjustingProduct.id,
          adjustment_type: adjustReason,
          quantity: amount,
          notes: adjustNotes || "Manual Ops adjustment",
        })
        .select("id");
      if (logged.error || !logged.data?.length) {
        toast.warning(`Stock is now ${newStockLevel}, but the adjustment record was not saved.`, {
          description: "Do not repeat the adjustment. Report this so the record can be added.",
          duration: Infinity,
        });
      } else {
        toast.success("Ready Goods Store updated");
      }
      setAdjustingProduct(null);
      setAdjustAmount("");
      setAdjustNotes("");
    } catch (error) {
      if (error instanceof StockStateUnknownError) {
        // Close the form and block this product, so the amount cannot be resubmitted before the quantity is read again.
        setUnconfirmedStock((prev) => new Set(prev).add(adjustingProduct.id));
        toast.error(error.message, { duration: Infinity });
        setAdjustingProduct(null);
        setAdjustAmount("");
        setAdjustNotes("");
        void fetchOpsData({ silent: true });
        setIsSubmitting(false);
        return;
      }
      const detail = (error as { message?: string } | null)?.message;
      toast.error(`Stock not updated${detail ? `: ${detail}` : "."}`);
    }
    void fetchOpsData({ silent: true });
    setIsSubmitting(false);
  };

  const handleCreateTask = async () => {
    if (!taskProduct || !taskDept || !taskQty) return;
    setIsSubmitting(true);
    try {
      const { data: orderData, error: orderError } = await supabase
        .from("orders")
        .insert({
          status: "in_production",
          sales_order_value: 0,
          order_number: `OPS-TASK-${Date.now()}`,
          order_origin: "central_operations",
        })
        .select("id")
        .single();

      if (orderError) throw orderError;

      const { error: itemError } = await supabase.from("order_items").insert({
        order_id: orderData.id,
        product_id: taskProduct,
        quantity: taskQty,
        department: taskDept,
        production_status: "pending",
        task_type: taskType,
      });

      if (itemError) throw itemError;

      toast.success("Task beamed to factory TV!", { icon: "🚀" });
      setIsTaskModalOpen(false);
      setTaskProduct("");
      setTaskQty("");
      setTaskDept("");
      void fetchOpsData({ silent: true });
    } catch (error) {
      toast.error("Failed to beam task.");
    }
    setIsSubmitting(false);
  };

  const getProductName = (item: OpsOrderItem) => item.products?.name || item.product?.name || "Unknown Item";
  const dispatchHint = (order: OpsOrder) =>
    order.requested_dispatch_date || order.estimated_despatch_date || order.admin_promised_date || order.created_at;

  const formatDate = (dateString: string) =>
    new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(new Date(dateString));

  const formatProdStatus = (s: string | null) => {
    if (!s) return null;
    return s.replace(/_/g, " ");
  };

  const truncate = (s: string | null, max: number) => {
    if (!s?.trim()) return null;
    const t = s.trim();
    return t.length <= max ? t : `${t.slice(0, max)}…`;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <Loader2 size={32} className="animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-20">
      <TopNavBar />
      <main className="pt-24 px-5 max-w-5xl mx-auto space-y-8">
        {/* Header Section */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-muted-foreground text-sm mb-1">
              <Settings2 size={16} /> Operations Head
            </div>
            <h1 className="text-2xl font-bold text-foreground">Factory Control</h1>
            <p className="text-sm text-muted-foreground mt-1">Route materials and manage physical inventory.</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void fetchOpsData({ silent: true })}
              disabled={isRefreshing}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border border-border bg-background hover:bg-muted/60 transition-colors disabled:opacity-60"
              title="Refresh routing and inventory"
            >
              <RefreshCw size={16} className={isRefreshing ? "animate-spin" : ""} />
              Refresh
            </button>
            <button
              onClick={() => setIsTaskModalOpen(true)}
              className="flex items-center gap-2 px-5 py-2.5 bg-slate-900 hover:bg-black text-white rounded-xl text-sm font-bold shadow-sm transition-transform active:scale-95"
            >
              <Zap size={16} className="text-amber-400" /> Beam Task
            </button>
            <div className="flex bg-muted/50 p-1 rounded-xl border border-border">
              <button
                onClick={() => setActiveTab("routing")}
                className={`flex-1 flex items-center justify-center gap-2 px-6 py-2 rounded-lg text-sm font-semibold transition-all ${activeTab === "routing" ? "bg-background text-foreground shadow-sm border border-border" : "text-muted-foreground hover:text-foreground"}`}
              >
                <LayoutGrid size={16} /> Routing
              </button>
              <button
                onClick={() => setActiveTab("store")}
                className={`flex-1 flex items-center justify-center gap-2 px-6 py-2 rounded-lg text-sm font-semibold transition-all ${activeTab === "store" ? "bg-background text-foreground shadow-sm border border-border" : "text-muted-foreground hover:text-foreground"}`}
              >
                <PackageSearch size={16} /> Ready Goods
              </button>
            </div>
          </div>
        </div>

        {/* ROUTING TAB */}
        {activeTab === "routing" &&
          (orders.length === 0 ? (
            <div className="text-center py-16 space-y-4 rounded-xl border border-dashed border-border bg-muted/20 px-6">
              <LayoutGrid size={40} className="mx-auto text-muted-foreground/40" />
              <p className="text-lg font-semibold text-foreground">No active operations</p>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                There are currently no orders in <span className="font-medium text-foreground">in production</span>. When
                finance releases cleared orders, they appear here for department routing.
              </p>
              {(financeReadyCount !== null || packedReadyCount !== null) && (
                <div className="flex flex-wrap justify-center gap-3 text-sm pt-2">
                  {financeReadyCount !== null && (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-foreground">
                      <span className="text-muted-foreground">Finance-ready (not in prod)</span>
                      <span className="font-bold tabular-nums">{financeReadyCount}</span>
                    </span>
                  )}
                  {packedReadyCount !== null && (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-foreground">
                      <span className="text-muted-foreground">Packed / dispatch queue</span>
                      <span className="font-bold tabular-nums">{packedReadyCount}</span>
                    </span>
                  )}
                </div>
              )}
              <p className="text-sm">
                <Link
                  to="/admin/finance-board"
                  className="font-semibold text-primary underline-offset-4 hover:underline"
                >
                  Open finance release board
                </Link>{" "}
                to verify receipts or release orders into production.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {orders.map((order) => {
                const totalItems = order.order_items?.length || 0;
                const assignedItems = order.order_items?.filter((i) => i.department).length || 0;
                const isFullyRouted = totalItems > 0 && assignedItems === totalItems;
                const isInternalTask = order.order_items?.some(
                  (i) => i.task_type === "standby" || i.task_type === "interdepartmental",
                );

                const canBeOptimized =
                  !isInternalTask &&
                  order.order_items?.some((item) => {
                    if (item.production_status === "completed" || !item.product_id) return false;
                    const stockAvailable = inventory.find((i) => i.id === item.product_id)?.stock || 0;
                    return stockAvailable > 0;
                  });

                return (
                  <div key={order.id} className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
                    <div className="p-4 border-b border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <p className="text-xs text-muted-foreground">
                          {isInternalTask ? "Internal Dispatch Auth" : (order.company?.business_name || "Factory Order")}
                        </p>
                        <p className="text-lg font-bold text-foreground">
                          {isInternalTask ? "AUTO-GENERATED" : `#${order.id.split("-")[0].toUpperCase()}`}
                        </p>
                        {!isInternalTask && totalItems > 0 && (
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {totalItems} line{totalItems === 1 ? "" : "s"} · {assignedItems} routed
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-3">
                        {canBeOptimized && (
                          <button
                            onClick={() => handleLegacyPartialSplitBlocked(order)}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 rounded-lg text-xs font-bold transition-all"
                            title="Partial fulfilment requires governed Core authority (Point 76)"
                          >
                            <Wand2 size={14} /> Auto-Fill (governed)
                          </button>
                        )}
                        {!isInternalTask && (
                          <span className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Calendar size={12} /> Dispatch: {formatDate(dispatchHint(order))}
                          </span>
                        )}
                        {isFullyRouted && (
                          <span className="flex items-center gap-1 text-xs font-semibold text-green-600">
                            <CheckCircle2 size={14} /> Fully Routed
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="divide-y divide-border">
                      {order.order_items?.map((item) => (
                        <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                          <div className="flex-1">
                            <p className="font-semibold text-foreground flex items-center gap-2">
                              {getProductName(item)}
                              {item.task_type === "standby" && (
                                <span className="text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-bold uppercase tracking-wider">
                                  Standby
                                </span>
                              )}
                              {item.task_type === "interdepartmental" && (
                                <span className="text-[10px] bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-bold uppercase tracking-wider">
                                  Internal
                                </span>
                              )}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-1.5">
                              {item.production_status &&
                                item.production_status !== "completed" &&
                                formatProdStatus(item.production_status) && (
                                  <span className="text-[10px] uppercase tracking-wide font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                                    {formatProdStatus(item.production_status)}
                                  </span>
                                )}
                            </div>
                            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground mt-1">
                              <span>Qty: {item.quantity}</span>
                              <span>Pack: {item.pack_size || "Standard"}</span>
                              <span>Carton: {item.carton_type || "Standard"}</span>
                              {item.weight_kg != null && item.weight_kg > 0 && (
                                <span>Weight: {item.weight_kg} kg</span>
                              )}
                              {item.actual_packed_qty != null && item.actual_packed_qty > 0 && (
                                <span>Packed qty: {item.actual_packed_qty}</span>
                              )}
                            </div>
                            {truncate(item.notes, 72) && (
                              <p className="text-xs text-muted-foreground/90 mt-1.5 italic border-l-2 border-border pl-2">
                                {truncate(item.notes, 72)}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-col sm:items-end gap-1.5 w-full sm:w-auto">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground hidden sm:block">
                              Route to dept
                            </span>
                            {item.production_status === "completed" ? (
                              <span className="flex items-center justify-center w-full sm:w-48 gap-1 px-3 py-2 text-xs font-semibold text-emerald-600 bg-emerald-50 rounded-lg border border-emerald-100">
                                <CheckCircle2 size={14} />{" "}
                                {item.department === "Ready Goods Store" ? "Pulled from Store" : "Done"}
                              </span>
                            ) : (
                              <select
                                value={item.department || ""}
                                onChange={(e) => handleAssignDepartment(item.id, e.target.value)}
                                className={`flex-1 sm:w-48 px-3 py-2.5 rounded-lg text-sm font-semibold border outline-none transition-colors ${item.department ? "bg-foreground text-background border-foreground" : "bg-background text-muted-foreground border-border hover:border-primary"}`}
                              >
                                <option value="">Route to Dept...</option>
                                {DEPARTMENTS.map((dept) => (
                                  <option key={dept} value={dept}>
                                    {dept}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}

        {/* STORE TAB */}
        {activeTab === "store" && (
          <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-border bg-muted/30">
              <h2 className="text-lg font-bold text-foreground">Physical Inventory</h2>
              <p className="text-sm text-muted-foreground">Adjust levels for the Ready Goods Store.</p>
            </div>
            <div className="divide-y divide-border">
              {inventory.map((item) => (
                <div key={item.id} className="p-4 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-foreground">{item.name}</p>
                    <p
                      className={`text-sm mt-1 ${item.stock > 0 ? "text-green-600 font-medium" : "text-muted-foreground"}`}
                    >
                      {unconfirmedStock.has(item.id) ? "Quantity not confirmed" : `${item.stock} in stock`}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      if (unconfirmedStock.has(item.id)) void handleCheckStock(item);
                      else setAdjustingProduct(item);
                    }}
                    disabled={checkingStockId === item.id}
                    className="px-4 py-2 bg-muted hover:bg-muted/80 text-foreground rounded-lg text-sm font-semibold transition-colors"
                  >
                    {unconfirmedStock.has(item.id) ? "Check quantity" : "Adjust"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TASK MODAL */}
        {isTaskModalOpen && (
          <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-[190] flex items-center justify-center p-4">
            <div className="bg-card w-full max-w-sm rounded-2xl p-6 border border-border shadow-lg">
              <div className="flex items-center gap-2 mb-1">
                <Zap size={20} className="text-amber-500" />
                <h3 className="text-lg font-bold">Beam Factory Task</h3>
              </div>
              <p className="text-sm text-muted-foreground mb-6">Send a direct order to a department TV.</p>
              <div className="space-y-4 mb-6">
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Priority / Task Type</label>
                  <select
                    value={taskType}
                    onChange={(e) => setTaskType(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-border bg-background text-sm font-semibold outline-none"
                  >
                    <option value="interdepartmental">🟡 Priority 2: Internal Assembly</option>
                    <option value="standby">🟢 Priority 3: Standby (Stock Fill)</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Product</label>
                  <select
                    value={taskProduct}
                    onChange={(e) => setTaskProduct(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-border bg-background text-sm outline-none"
                  >
                    <option value="">Select a product...</option>
                    {inventory.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Quantity</label>
                    <input
                      type="number"
                      min="1"
                      value={taskQty}
                      onChange={(e) => setTaskQty(Number(e.target.value))}
                      placeholder="0"
                      className="w-full p-2.5 rounded-lg border border-border bg-background text-sm outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Target Dept.</label>
                    <select
                      value={taskDept}
                      onChange={(e) => setTaskDept(e.target.value)}
                      className="w-full p-2.5 rounded-lg border border-border bg-background text-sm outline-none"
                    >
                      <option value="">Select...</option>
                      {DEPARTMENTS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setIsTaskModalOpen(false)}
                  className="flex-1 py-2.5 rounded-lg font-semibold text-muted-foreground bg-muted hover:bg-muted/80 transition-colors text-sm"
                >
                  Cancel
                </button>
                <button
                  onClick={handleCreateTask}
                  disabled={isSubmitting}
                  className="flex-1 py-2.5 rounded-lg font-semibold text-background bg-foreground hover:bg-foreground/90 transition-colors text-sm flex items-center justify-center"
                >
                  {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : "Beam to TV"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ADJUST MODAL */}
        {adjustingProduct && (
          <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-[190] flex items-center justify-center p-4">
            <div className="bg-card w-full max-w-sm rounded-2xl p-6 border border-border shadow-lg">
              <h3 className="text-lg font-bold mb-1">Adjust {adjustingProduct.name}</h3>
              <p className="text-sm text-muted-foreground mb-6">
                Current: <span className="font-bold text-foreground">{adjustingProduct.stock}</span>
              </p>
              <div className="space-y-4 mb-6">
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Type of Adjustment</label>
                  <select
                    value={adjustReason}
                    onChange={(e) => setAdjustReason(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-border bg-background text-sm outline-none"
                  >
                    <option value="excess_production">➕ Add (Excess Production)</option>
                    <option value="manual_correction">➕ Add (Manual Correction)</option>
                    <option value="wastage">➖ Remove (Wastage/Spoiled)</option>
                    <option value="damage">➖ Remove (Damaged)</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Quantity</label>
                  <input
                    type="number"
                    min="1"
                    value={adjustAmount}
                    onChange={(e) => setAdjustAmount(Number(e.target.value))}
                    className="w-full p-2.5 rounded-lg border border-border bg-background text-sm outline-none"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setAdjustingProduct(null)}
                  className="flex-1 py-2.5 rounded-lg font-semibold text-muted-foreground bg-muted hover:bg-muted/80 transition-colors text-sm"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAdjustStock}
                  disabled={isSubmitting}
                  className="flex-1 py-2.5 rounded-lg font-semibold text-background bg-foreground hover:bg-foreground/90 transition-colors text-sm flex items-center justify-center"
                >
                  {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : "Save"}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default AdminOperations;
