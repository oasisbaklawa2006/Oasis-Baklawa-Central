import { LoadFailed } from "@/components/admin/LoadFailed";
import ReorderRemindersPanel from "@/components/sales/ReorderRemindersPanel";
import { useCallback, useEffect, useState, useMemo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Loader2, Search, Building2, Wallet, IndianRupee, TrendingUp, Target, AlertCircle, ExternalLink } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { salesCustomer360RouteForCompany } from "@/lib/customer-360/customer360Identity";
import { getWalletBalance } from "@/lib/order-authority/creditWalletAuthorityClient";
import { format, startOfMonth } from "date-fns";
import type { Database } from "@/integrations/supabase/types";
import SalesCrmLiteWorkspace from "@/components/sales/crm-lite/SalesCrmLiteWorkspace";
import type { CrmLiteCompany } from "@/lib/crm-lite/salesCrmLiteTypes";

type OrderRow = Database["public"]["Tables"]["orders"]["Row"];
type ClientInteractionRow = Database["public"]["Tables"]["client_interactions"]["Row"];

type SalesCompany = CrmLiteCompany;

type SalesOrder = Pick<OrderRow, "id" | "company_id" | "sales_order_value" | "status" | "created_at">;

type SalesInteraction = Pick<ClientInteractionRow, "id" | "company_id">;

const SalesDashboard = () => {
  const { user, loading: authLoading } = useAuth();
  const [companies, setCompanies] = useState<SalesCompany[]>([]);
  const [rosterLoadFailed, setRosterLoadFailed] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [search, setSearch] = useState("");

  // Live revenue data
  const [monthOrders, setMonthOrders] = useState<SalesOrder[]>([]);
  const [interactions, setInteractions] = useState<SalesInteraction[]>([]);
  const [overdueTasks, setOverdueTasks] = useState(0);

  const [assistFocusCompanyId, setAssistFocusCompanyId] = useState<string | null>(null);
  const [searchParams] = useSearchParams();
  const initialCrmTab = searchParams.get("crmTab") ?? undefined;
  const rosterFetchGenerationRef = useRef(0);

  const fetchRoster = useCallback(async () => {
    if (!user) return;
    const gen = ++rosterFetchGenerationRef.current;
    setDataLoading(true);
    setRosterLoadFailed(false);
    const { data: comps, error } = await supabase
      .from("companies")
      .select("id, business_name, gst_number, status, credit_limit, current_balance, allow_credit, created_at, price_tier, discount_percentage")
      .eq("status", "approved")
      .eq("account_manager_id", user.id)
      .order("business_name");
    if (error) {
      if (gen !== rosterFetchGenerationRef.current) return;
      setRosterLoadFailed(true);
      setCompanies([]);
      setMonthOrders([]);
      setInteractions([]);
      setOverdueTasks(0);
      setDataLoading(false);
      return;
    }
    const companyList: SalesCompany[] = await Promise.all((comps || []).map(async (company) => {
      try {
        return { ...company, wallet_balance: await getWalletBalance(company.id) } as SalesCompany;
      } catch {
        return { ...company, wallet_balance: null } as SalesCompany;
      }
    }));
    if (gen !== rosterFetchGenerationRef.current) return;
    setCompanies(companyList);

    const companyIds = companyList.map((c) => c.id);
    if (companyIds.length > 0) {
      const monthStart = startOfMonth(new Date()).toISOString();
      const { data: orders, error: ordersError } = await supabase
        .from("orders")
        .select("id, company_id, sales_order_value, status, created_at")
        .in("company_id", companyIds)
        .gte("created_at", monthStart)
        .not("status", "in", '("draft","cart","cancelled")');

      const { data: ints, error: intsError } = await supabase
        .from("client_interactions")
        .select("id, company_id")
        .in("company_id", companyIds)
        .eq("executive_id", user.id);

      const today = format(new Date(), "yyyy-MM-dd");
      const { count, error: tasksError } = await supabase
        .from("crm_tasks")
        .select("id", { count: "exact", head: true })
        .eq("sales_exec_id", user.id)
        .eq("status", "pending")
        .lt("due_date", today);

      if (ordersError || intsError || tasksError) {
        if (gen !== rosterFetchGenerationRef.current) return;
        setRosterLoadFailed(true);
        setMonthOrders([]);
        setInteractions([]);
        setOverdueTasks(0);
        setDataLoading(false);
        return;
      }

      if (gen !== rosterFetchGenerationRef.current) return;
      setMonthOrders(orders || []);
      setInteractions(ints || []);
      setOverdueTasks(count || 0);
    } else {
      if (gen !== rosterFetchGenerationRef.current) return;
      setMonthOrders([]);
      setInteractions([]);
      setOverdueTasks(0);
    }
    if (gen !== rosterFetchGenerationRef.current) return;
    setDataLoading(false);
  }, [user]);

  useEffect(() => {
    if (authLoading || !user) return;
    void fetchRoster();
  }, [user, authLoading, fetchRoster]);

  // Derived KPIs
  const monthRevenue = useMemo(() =>
    monthOrders.reduce((s, o) => s + (o.sales_order_value || 0), 0), [monthOrders]);
  const monthOrderCount = monthOrders.length;

  const rosterTouchRate = useMemo(() => {
    if (companies.length === 0) return 0;
    const clientsWithInteraction = new Set(interactions.map((i) => i.company_id));
    return Math.round((clientsWithInteraction.size / companies.length) * 100);
  }, [companies, interactions]);

  if (authLoading) {
    return <div className="min-h-screen flex items-center justify-center bg-background"><Loader2 size={24} className="animate-spin text-primary" /></div>;
  }

  const filtered = companies.filter(c =>
    c.business_name?.toLowerCase().includes(search.toLowerCase()) ||
    c.gst_number?.toLowerCase().includes(search.toLowerCase())
  );

  // A failed read must not read as zero clients, orders or revenue.
  const rosterMissing = rosterLoadFailed && companies.length === 0;
  const walletUnavailable = rosterLoadFailed || companies.some((c) => c.wallet_balance == null);
  const totalWallet = companies.reduce((s, c) => s + (c.wallet_balance ?? 0), 0);
  const totalCredit = companies.reduce((s, c) => s + (c.credit_limit || 0), 0);

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b border-border bg-card px-6 py-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Sales Executive Console</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Client management & credit operations</p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button asChild size="sm" variant="outline"><Link to="/sales/packing-booking">Book packing material</Link></Button>
            <Badge variant="outline" className="text-xs">SALES EXECUTIVE</Badge>
          </div>
        </div>
      </header>

      <div className="p-6 space-y-6 max-w-7xl mx-auto">
        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <Card>
            <CardContent className="flex items-center gap-3 p-4">
              <div className="p-2 rounded-lg bg-primary/10"><Building2 size={18} className="text-primary" /></div>
              <div>
                <p className="text-xs text-muted-foreground">Clients</p>
                <p className="text-xl font-semibold text-foreground">{rosterMissing ? "—" : companies.length}</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center gap-3 p-4">
              <div className="p-2 rounded-lg bg-primary/10"><TrendingUp size={18} className="text-primary" /></div>
              <div>
                <p className="text-xs text-muted-foreground">Orders (Month)</p>
                <p className="text-xl font-semibold text-foreground">{rosterLoadFailed ? "—" : monthOrderCount}</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center gap-3 p-4">
              <div className="p-2 rounded-lg bg-primary/10"><IndianRupee size={18} className="text-primary" /></div>
              <div>
                <p className="text-xs text-muted-foreground">Revenue (Month)</p>
                <p className="text-xl font-semibold text-foreground">{rosterLoadFailed ? "—" : `₹${monthRevenue.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`}</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center gap-3 p-4">
              <div className="p-2 rounded-lg bg-primary/10"><Wallet size={18} className="text-primary" /></div>
              <div>
                <p className="text-xs text-muted-foreground">Wallet Pool</p>
                <p className="text-xl font-semibold text-foreground">{walletUnavailable ? "Unavailable" : `₹${totalWallet.toLocaleString()}`}</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center gap-3 p-4">
              <div className="p-2 rounded-lg bg-primary/10"><Target size={18} className="text-primary" /></div>
              <div>
                <p className="text-xs text-muted-foreground">Roster touch rate</p>
                <p className="text-xl font-semibold text-foreground">{rosterLoadFailed ? "—" : `${rosterTouchRate}%`}</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center gap-3 p-4">
              <div className={`p-2 rounded-lg ${overdueTasks > 0 ? "bg-destructive/10" : "bg-primary/10"}`}>
                <AlertCircle size={18} className={overdueTasks > 0 ? "text-destructive" : "text-primary"} />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Overdue Tasks</p>
                <p className={`text-xl font-semibold ${overdueTasks > 0 ? "text-destructive" : "text-foreground"}`}>{rosterLoadFailed ? "—" : overdueTasks}</p>
              </div>
            </CardContent>
          </Card>
        </div>

        <ReorderRemindersPanel />

        {/* Client Roster */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Client Roster</CardTitle>
              <div className="relative w-64">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input aria-label="Search clients" placeholder="Search clients…" className="pl-9 h-9 text-sm" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {rosterLoadFailed && !rosterMissing && (
              <div className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
                <p className="text-destructive">Could not load this month's activity.</p>
                <Button size="sm" variant="outline" onClick={() => void fetchRoster()}>Retry</Button>
              </div>
            )}
            {dataLoading ? (
              <div className="flex justify-center py-12"><Loader2 size={20} className="animate-spin text-primary" /></div>
            ) : rosterMissing ? (
              <LoadFailed what="your client roster" onRetry={() => void fetchRoster()} />
            ) : filtered.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground py-12">No approved companies found.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Company</TableHead>
                    <TableHead>GST</TableHead>
                    <TableHead>Tier</TableHead>
                    <TableHead className="text-right">Wallet</TableHead>
                    <TableHead className="text-right">Credit Limit</TableHead>
                    <TableHead className="text-right">Balance Due</TableHead>
                    <TableHead className="text-center">Customer 360</TableHead>
                    <TableHead className="text-center">Assist</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.business_name}</TableCell>
                      <TableCell className="text-muted-foreground text-xs">{c.gst_number || "—"}</TableCell>
                      <TableCell><Badge variant="outline" className="text-[10px]">{c.price_tier?.replace(/_/g, " ") || "Standard"}</Badge></TableCell>
                      <TableCell className="text-right font-mono text-sm">{c.wallet_balance == null ? "Unavailable" : `₹${c.wallet_balance.toLocaleString()}`}</TableCell>
                      <TableCell className="text-right font-mono text-sm">₹{(c.credit_limit || 0).toLocaleString()}</TableCell>
                      <TableCell className="text-right font-mono text-sm">₹{(c.current_balance || 0).toLocaleString()}</TableCell>
                      <TableCell className="text-center">
                        <Button asChild size="sm" variant="outline" className="h-8 text-xs gap-1">
                          <Link to={salesCustomer360RouteForCompany(c.id)}>
                            <ExternalLink size={12} />
                            View 360
                          </Link>
                        </Button>
                      </TableCell>
                      <TableCell className="text-center">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 text-xs"
                          onClick={() => {
                            setAssistFocusCompanyId(c.id);
                            document.getElementById("sales-crm-lite-workspace")?.scrollIntoView({ behavior: "smooth", block: "start" });
                          }}
                        >
                          Open assist
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {user && companies.length > 0 && (
          <div id="sales-crm-lite-workspace">
            <SalesCrmLiteWorkspace
              userId={user.id}
              companies={companies}
              assistFocusCompanyId={assistFocusCompanyId}
              initialTab={initialCrmTab}
            />
          </div>
        )}
      </div>

    </div>
  );
};

export default SalesDashboard;
