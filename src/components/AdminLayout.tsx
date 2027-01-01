import { NavLink, Outlet, useLocation } from "react-router-dom";
import OtherAppLinks from "@/components/appverse/OtherAppLinks";
import { isAuthorizedForAdminPath } from "@/lib/appverse/routeAccess";
import { isThreePgsLinkRefused } from "@/lib/threePgsMenu";
import {
  LayoutDashboard, UserCheck, ClipboardList, Truck, DollarSign, LogOut, Menu, X, Loader2,
  Headphones, Users, Package, BarChart3, Scale, Globe, Settings, Shield, MessageCircle,
  Factory, PackageCheck, Landmark, AlertCircle, Languages, Bell, Sparkles, Monitor, Megaphone, Store,
  ScanLine, CalendarDays, Warehouse, Box, Boxes, ListOrdered, AlertOctagon, ScanBarcode, Network, Gauge, LayoutGrid, Search, PackageMinus,
  Workflow, Link2, Inbox, Brain, CalendarCheck2, ScrollText, PackageSearch, Receipt, HelpCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { canResolveCommercialComplaint, COMPLAINT_FINANCE_ROUTE } from "@/lib/support/complaintBridge";
import { useAuth } from "@/hooks/useAuth";
import { useLanguage } from "@/hooks/useLanguage";
import { useApplicationBadge } from "@/hooks/useApplicationBadge";
import { useWhatsAppNeedsActionCount } from "@/hooks/useWhatsAppNeedsActionCount";
import { useWhatsAppPermissions } from "@/hooks/useWhatsAppPermissions";
import logoImg from "@/assets/logo-open.png";
import PanicAlertBanner from "@/components/PanicAlertBanner";
import AdminRouteGuard from "@/components/AdminRouteGuard";
import AdminHelpSidebar from "@/components/AdminHelpSidebar";
import OnboardingOverlay from "@/components/OnboardingOverlay";
import AdminSidebarNav from "@/components/appverse/AdminSidebarNav";
import type { AdminNavSection } from "@/components/appverse/adminNavModel";
import AppverseMobileNav from "@/components/appverse/AppverseMobileNav";
import AppverseAdminHome from "@/pages/admin/AppverseAdminHome";
import { signOutAndClearSession } from "@/utils/authSession";
import { useAdminRealtimeToasts } from "@/hooks/useAdminRealtimeToasts";
import { shouldHideAdvancedGovernanceNav } from "@/lib/golden-chain/operatorNavigation";
import { isDispatchRole } from "@/lib/auth/securityGatePolicy";
import { canOpenPackingFloor } from "@/lib/packingFloor/roles";
import { getAllowedModulesForRole, hasModuleAccess, type AppVerseModuleKey } from "@/lib/appverse/roleAccess";
import { canAccessGoldenChainOperatorRoute } from "@/lib/appverse/routeAccess";
import { canAccessCentralOrderPool } from "@/lib/centralOrderPool/centralOrderPoolAccess";
import AdminRouteSuspense from "@/components/AdminRouteSuspense.tsx";
import AppverseCommandPalette from "@/components/appverse/AppverseCommandPalette";
import { hasOpenModalDialog } from "@/lib/appverse/openModal";
import AppverseAlertsDrawer from "@/components/appverse/AppverseAlertsDrawer";
import { AppverseShellContainerProvider } from "@/components/appverse/AppverseShellContainer";
import { useTitleFromHeading } from "@/hooks/useTitleFromHeading";

const AdminLayout = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [shellNode, setShellNode] = useState<HTMLDivElement | null>(null);
  const [mainNode, setMainNode] = useState<HTMLElement | null>(null);
  useTitleFromHeading(mainNode);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        // Never open the palette over another modal: Radix hides the shell (aria-hidden) while one is open.
        setCommandPaletteOpen((isOpen) => (isOpen ? false : !hasOpenModalDialog()));
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);
  const { user, loading: authLoading, role: authRole } = useAuth();
  const role = authRole ? authRole.trim().toUpperCase() : null;
  const navigate = useNavigate();
  const location = useLocation();
  const { t, lang, setLang } = useLanguage();
  const isAdmin = role === "SUPER_ADMIN" || role === "ADMIN";
  const pendingApplications = useApplicationBadge(isAdmin);
  useAdminRealtimeToasts(!!user && !authLoading);
  const waPermissions = useWhatsAppPermissions();
  const canSeeWhatsAppInbox = !waPermissions.loading && waPermissions.has("wa.intake.read");
  const whatsAppNeedsAction = useWhatsAppNeedsActionCount(canSeeWhatsAppInbox, user?.id ?? null);

  const navSections: AdminNavSection[] = [
    {
      key: "home", title: "Home", shortTitle: "Home", icon: LayoutDashboard,
      items: [
        { to: "/admin", icon: LayoutDashboard, label: "Home", end: true, moduleKey: "dashboard" },
      ],
    },
    {
      key: "orders", title: t("Orders"), shortTitle: "Orders", icon: ClipboardList,
      items: [
        { to: "/admin/central-pool", icon: Inbox, label: "Central Order Pool", moduleKey: "orders" },
        { to: "/admin/order-management", icon: ClipboardList, label: t("Order Pipeline"), moduleKey: "orders" },
        { to: "/admin/exceptions", icon: AlertCircle, label: t("Exceptions"), moduleKey: "exceptions" },
        { to: "/admin/store-coordination", icon: Store, label: "Store coordination", moduleKey: "orders" },
      ],
    },
    {
      key: "customers", title: "Customers & Sales", shortTitle: "Customers", icon: UserCheck,
      items: [
        { to: "/admin/clients", icon: UserCheck, label: t("Clients"), moduleKey: "clients" },
        { to: "/admin/gifting-enquiries", icon: UserCheck, label: t("Gifting enquiries"), moduleKey: "clients" },
        { to: "/admin/support", icon: Headphones, label: t("Support"), moduleKey: "support" },
        { to: "/sales/dashboard", icon: BarChart3, label: t("Sales Console"), moduleKey: "clients" },
      ],
    },
    {
      key: "production", title: t("Production"), shortTitle: "Production", icon: Factory,
      items: [
        { to: "/operations-controller", icon: LayoutGrid, label: "Production board", end: false, moduleKey: "production" },
        { to: "/packing-floor", icon: LayoutGrid, label: "Packing & Assembly wall", end: false, moduleKey: "dashboard" },
        { to: "/admin/assembly-tasks", icon: PackageCheck, label: "Assembly", moduleKey: "production" },
        { to: "/admin/boms/packaging", icon: Boxes, label: "Packaging BOMs", moduleKey: "production" },
        { to: "/admin/boms/assembly", icon: Boxes, label: "Assembly BOMs", moduleKey: "production" },
        { to: "/admin/order-management?view=production", icon: Factory, label: t("Production"), moduleKey: "production" },
        { to: "/admin/production-demand-planner", icon: Factory, label: "Production demand planner", moduleKey: "production" },
      ],
    },
    {
      key: "stores", title: "Stores & stock", shortTitle: "Stores", icon: Boxes,
      items: [
        { to: "/admin/ready-goods", icon: Package, label: "Ready Goods", moduleKey: "inventory" },
        { to: "/admin/ready-goods-stock", icon: Boxes, label: "RGS ready stock", moduleKey: "inventory" },
        { to: "/admin/ready-goods-day-close", icon: CalendarCheck2, label: "RGS day closing", moduleKey: "inventory_audit" },
        { to: "/admin/inventory", icon: PackageCheck, label: t("Factory Stock"), moduleKey: "inventory" },
        { to: "/admin/3pgs-packing-material", icon: PackageSearch, label: "3PGS packing material", moduleKey: "inventory" },
        { to: "/admin/carton-explorer", icon: Box, label: "Carton explorer", end: false, moduleKey: "inventory" },
        { to: "/admin/inventory-receiving", icon: PackageCheck, label: "Goods receiving", moduleKey: "inventory" },
        { to: "/admin/inventory-bins", icon: Boxes, label: "Racks and bins", moduleKey: "inventory" },
        { to: "/admin/3pgs-procurement-queue", icon: PackageSearch, label: "3PGS procurement", moduleKey: "inventory" },
        { to: "/admin/3pgs-outlet-bookings", icon: Store, label: "Outlet bookings", moduleKey: "inventory" },
        { to: "/admin/3pgs-visibility", icon: PackageSearch, label: "3PGS satellite stores", moduleKey: "inventory" },
        { to: "/admin/3pgs-mobile-urgent", icon: AlertCircle, label: "3PGS urgent", moduleKey: "inventory" },
        { to: "/admin/3pcs-store", icon: Store, label: "3PCS booking", moduleKey: "inventory" },
      ],
    },
    {
      key: "dispatch", title: "Dispatch & gate", shortTitle: "Dispatch", icon: Truck,
      items: [
        { to: "/admin/dispatch-mgmt", icon: Truck, label: "Dispatch", moduleKey: "packing" },
        { to: "/admin/order-management?view=packing", icon: PackageCheck, label: t("Packing & Dispatch"), moduleKey: "packing" },
        { to: "/security-gate", icon: Shield, label: "Security Gate", moduleKey: "packing" },
        { to: "/admin/dispatch-finalization", icon: Truck, label: "After the gate", moduleKey: "dispatch" },
        { to: "/admin/label-command-center", icon: ScanLine, label: "Label command center", moduleKey: "orders" },
      ],
    },
    {
      key: "finance", title: t("Finance"), shortTitle: "Finance", icon: DollarSign,
      items: [
        { to: "/admin/accounts-release", icon: Landmark, label: t("Accounts & Release"), moduleKey: "accounts" },
        { to: "/admin/finance", icon: DollarSign, label: "Confirm orders", moduleKey: "finance" },
        { to: "/admin/finance-board", icon: Receipt, label: "Finance release board", moduleKey: "finance" },
        { to: COMPLAINT_FINANCE_ROUTE, icon: Receipt, label: "Commercial complaints", moduleKey: "finance" },
      ],
    },
    {
      key: "products", title: "Products & prices", shortTitle: "Products", icon: Package,
      items: [
        { to: "/admin/products", icon: Package, label: t("Products"), moduleKey: "products" },
        { to: "/admin/catalogue-approvals", icon: Inbox, label: "Catalogue approvals", moduleKey: "products" },
        { to: "/admin/merchandising", icon: Sparkles, label: t("Merchandising"), moduleKey: "products" },
        { to: "/admin/catalogue-sync", icon: Link2, label: "Catalogue sync", moduleKey: "products" },
        { to: "/admin/pricing", icon: BarChart3, label: t("Pricing"), moduleKey: "pricing" },
        { to: "/admin/moq", icon: Scale, label: t("MOQ Rules"), moduleKey: "moq" },
        { to: "/admin/currency", icon: Globe, label: t("Currency"), moduleKey: "currency" },
      ],
    },
    {
      key: "reports", title: "Reports", shortTitle: "Reports", icon: BarChart3,
      items: [
        { to: "/admin/management-command-center", icon: BarChart3, label: "Management CMD", end: false, moduleKey: "management_reporting" },
        { to: "/admin/heartbeat", icon: Gauge, label: "Executive Dashboard", end: false, moduleKey: "cmd_war_room" },
        { to: "/admin/live-work-queues", icon: ListOrdered, label: "Live work queues", end: false, moduleKey: "cmd_war_room" },
        { to: "/admin/ready-goods-reports", icon: ScrollText, label: "RGS reports & audit", moduleKey: "inventory_audit" },
        { to: "/admin/operational-search", icon: Search, label: "Operational search", moduleKey: "cmd_war_room" },
        { to: "/admin/intelligence", icon: Gauge, label: "Intelligence", moduleKey: "management_reporting" },
        { to: "/admin/target-vs-actual", icon: BarChart3, label: "Target vs actual", moduleKey: "cmd_war_room" },
        { to: "/admin/sales-hub", icon: BarChart3, label: "Sales performance", moduleKey: "cmd_war_room" },
      ],
    },
    {
      key: "setup", title: "Setup", shortTitle: "Setup", icon: Settings,
      items: [
        { to: "/admin/users", icon: Users, label: t("Users"), moduleKey: "users" },
        { to: "/admin/settings", icon: Settings, label: t("Settings"), moduleKey: "settings" },
        { to: "/admin/announcements", icon: Megaphone, label: t("Announcements"), moduleKey: "settings" },
        { to: "/admin/notifications", icon: Bell, label: t("Notifications"), moduleKey: "settings" },
        { to: "/admin/display-management", icon: Monitor, label: t("Display Management"), moduleKey: "settings" },
        { to: "/admin/logistics", icon: Truck, label: t("Logistics"), moduleKey: "settings" },
      ],
    },
    {
      key: "records", title: "Records & checks", shortTitle: "Records", icon: Shield,
      items: [
        { to: "/admin/audit", icon: Shield, label: t("Audit Trail"), moduleKey: "audit" },
        { to: "/admin/scan-timeline", icon: ScanBarcode, label: "Scan timeline", end: false, moduleKey: "inventory" },
        { to: "/admin/reservation-board", icon: ListOrdered, label: "Reservation board", end: false, moduleKey: "inventory_audit" },
        { to: "/admin/stock-finalization", icon: PackageMinus, label: "Stock finalization", end: false, moduleKey: "inventory_audit" },
        { to: "/admin/dispatch-readiness", icon: ClipboardList, label: "Dispatch readiness", moduleKey: "dispatch" },
        { to: "/admin/dispatch-completion", icon: Truck, label: "Dispatch completion", moduleKey: "dispatch" },
        { to: "/admin/finance-governance", icon: Landmark, label: "Finance governance", moduleKey: "finance_audit" },
        { to: "/admin/customer-timeline-preview", icon: CalendarDays, label: "Customer timeline preview", moduleKey: "cmd_war_room" },
        { to: "/admin/golden-chain-operator", icon: Workflow, label: "Golden Chain Operator", moduleKey: "dispatch" },
        { to: "/admin/entity-graph-explorer", icon: Network, label: "Entity graph explorer", end: false, moduleKey: "cmd_war_room" },
      ],
    },
  ];

  const handleLogout = async () => { await signOutAndClearSession(); navigate("/splash"); };

  if (authLoading) {
    return <div className="min-h-screen flex items-center justify-center bg-background"><Loader2 size={24} className="animate-spin text-primary" /></div>;
  }

  const allowedModules = getAllowedModulesForRole(role);
  const hasAccess = (moduleKey: AppVerseModuleKey) => hasModuleAccess(allowedModules, moduleKey);
  const hideAdvancedGovernance = shouldHideAdvancedGovernanceNav(role);

  const canAccessGoldenChainOperator = () => canAccessGoldenChainOperatorRoute(role);

  const filteredSections = navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        if (item.to === "/packing-floor" && !canOpenPackingFloor(role)) return false;
        if (item.to === COMPLAINT_FINANCE_ROUTE && !canResolveCommercialComplaint(role)) return false;
        if (item.to === "/admin/central-pool") {
          if (!canAccessCentralOrderPool(role)) return false;
        } else if (item.to === "/admin/golden-chain-operator") {
          if (!canAccessGoldenChainOperator()) return false;
        } else if (item.to === "/security-gate" && isDispatchRole(role)) {
          return false;
        } else if (!hasAccess(item.moduleKey)) {
          return false;
        }
        if (hideAdvancedGovernance && item.moduleKey.endsWith("_audit")) return false;
        // Never list a tool the route guard would refuse.
        if (!isAuthorizedForAdminPath(item.to.split("?")[0], role)) return false;
        if (isThreePgsLinkRefused(item.to, role)) return false;
        return true;
      }),
    }))
    .filter((section) => section.items.length > 0);

  const isAppverseHome = location.pathname === "/admin" || location.pathname === "/admin/";

  return (
    <div
      ref={setShellNode}
      className="appverse-shell min-h-screen flex bg-background max-w-[100vw] overflow-x-hidden"
    >
      <AppverseShellContainerProvider value={shellNode}>
      <AppverseCommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        sections={filteredSections}
      />
      {sidebarOpen && <div className="fixed inset-0 bg-black/30 z-40 lg:hidden" onClick={() => setSidebarOpen(false)} />}

      <aside className={`fixed lg:sticky lg:top-0 lg:h-screen inset-y-0 left-0 z-50 w-72 flex flex-col bg-card border-r border-border transition-transform lg:translate-x-0 ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}`}
        style={{ boxShadow: "2px 0 12px rgba(0,0,0,0.04)" }}>
        <div className="p-5 flex items-center gap-3 border-b border-border">
          <img src={logoImg} alt="Oasis" className="h-7 object-contain" />
          <div className="min-w-0">
            <span className="block text-ui-h5 text-primary">App-Verse</span>
            <span className="block truncate text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Central workspace</span>
          </div>
          <button aria-label="Close navigation" className="ml-auto lg:hidden" onClick={() => setSidebarOpen(false)}><X size={18} className="text-muted-foreground" /></button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
          {canSeeWhatsAppInbox && hasAccess("support") && (
            <NavLink
              to="/admin/operator-inbox"
              onClick={() => {
                setSidebarOpen(false);
              }}
              data-nav-primary-whatsapp-inbox
              className={({ isActive }) => `mb-4 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ${isActive ? "bg-primary/10 text-primary" : "text-foreground hover:bg-muted"}`}
            >
              <MessageCircle size={18} />
              <span className="flex-1">WhatsApp Inbox</span>
              {whatsAppNeedsAction !== null && whatsAppNeedsAction > 0 && (
                <span
                  className="ml-auto flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-bold text-destructive-foreground"
                  aria-label={`${whatsAppNeedsAction} need action`}
                  data-nav-whatsapp-needs-action
                >
                  {whatsAppNeedsAction > 99 ? "99+" : whatsAppNeedsAction}
                </span>
              )}
            </NavLink>
          )}
          <AdminSidebarNav
            sections={filteredSections}
            pendingApplications={pendingApplications}
            onNavigate={() => { setSidebarOpen(false); }}
            onSearch={() => { setSidebarOpen(false); setCommandPaletteOpen(true); }}
          />
          <div className="mt-3">
            <OtherAppLinks />
          </div>
        </div>

        <div className="px-3 py-2 border-t border-border">
          <div className="flex items-center gap-2">
            <Languages size={14} className="text-muted-foreground" />
            <button onClick={() => setLang(lang === "en" ? "hi" : "en")} className="text-xs font-ui font-medium text-muted-foreground hover:text-primary transition-colors">{lang === "en" ? "हिंदी" : "English"}</button>
          </div>
        </div>

        <div className="p-3 border-t border-border">
          <button onClick={handleLogout} className="flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-ui font-medium text-muted-foreground hover:text-destructive hover:bg-destructive/5 transition-colors w-full"><LogOut size={16} />{t("Sign Out")}</button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-h-screen min-w-0 max-w-full overflow-x-hidden">
        <header className="h-14 flex items-center px-5 border-b border-border bg-card lg:hidden">
          <button aria-label="Open navigation" onClick={() => setSidebarOpen(true)}><Menu size={20} className="text-primary" /></button>
          <div className="ml-3">
            <span className="block text-ui-h5 text-primary">Oasis App-Verse</span>
            <span className="block text-[10px] text-muted-foreground">Role-based command view</span>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <button type="button" aria-label="Help" onClick={() => { setHelpOpen(true); }} className="grid h-11 w-11 place-items-center rounded-md hover:bg-muted">
              <HelpCircle size={20} aria-hidden />
            </button>
            <AppverseAlertsDrawer />
          </div>
        </header>
        <div className="hidden lg:flex items-center justify-end gap-3 px-5 h-9 bg-card/60 border-b border-border text-[10px] font-medium tracking-wide">
          <button type="button" aria-label="Help" onClick={() => { setHelpOpen(true); }} className="grid h-8 w-8 place-items-center rounded-md hover:bg-muted">
            <HelpCircle size={16} aria-hidden />
          </button>
          <AppverseAlertsDrawer />
        </div>
        <PanicAlertBanner />
        <main ref={setMainNode} className="flex-1 p-4 pb-24 sm:p-6 sm:pb-24 lg:pb-6 overflow-y-auto overflow-x-hidden max-w-full">
          <AdminRouteGuard>
            {isAppverseHome ? (
              <AppverseAdminHome />
            ) : (
              <AdminRouteSuspense>
                <Outlet />
              </AdminRouteSuspense>
            )}
          </AdminRouteGuard>
        </main>
      </div>
      <AppverseMobileNav sections={filteredSections} role={role} onOpenMenu={() => { setSidebarOpen(true); }} />
      <AdminHelpSidebar open={helpOpen} onOpenChange={setHelpOpen} />
      <OnboardingOverlay />
      </AppverseShellContainerProvider>
    </div>
  );
};

export default AdminLayout;
