import { useTitleFromHeading } from "@/hooks/useTitleFromHeading";
import { lazy, Suspense, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Link, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";

import { LanguageProvider } from "./contexts/LanguageContext.tsx";
import { CurrencyProvider } from "./contexts/CurrencyContext.tsx";

import { Navigate } from "react-router-dom";
import ProtectedRoute from "@/components/ProtectedRoute";
import AdminLayout from "@/components/AdminLayout.tsx";

// Eager — small, used on initial paint / auth flow
import AuthEntry from "./pages/AuthEntry.tsx";
import Splash from "./pages/Splash.tsx";
import NotFound from "./pages/NotFound.tsx";
import ErrorBoundary from "./components/ErrorBoundary.tsx";
import AuthErrorListener from "./components/AuthErrorListener.tsx";
import RoleProtectedRoute from "@/components/RoleProtectedRoute";
import { AUTHENTICATOR_ROLES } from "@/lib/auth/staffAuthenticatorRoles";
import TvDeviceRoute from "@/components/TvDeviceRoute";
import { WhatsAppPermissionRoute } from "@/components/WhatsAppPermissionRoute";
import AdminModuleRoute from "@/components/AdminModuleRoute";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { getRoleDestination, isStaffRole, isStorefrontRole, normalizeRole } from "@/lib/auth-routing";
import { COMPLAINT_FINANCE_ROUTE } from "@/lib/support/complaintBridge";
import { SECURITY_GATE_ALLOWED_ROLES } from "@/lib/auth/securityGatePolicy";
import { PACKING_FLOOR_ROLES } from "@/lib/packingFloor/roles";

// Lazy — split out of the main bundle
const ResetPassword = lazy(() => import("./pages/ResetPassword.tsx"));
const BuyerApp = lazy(() => import("./pages/customer/BuyerApp.tsx"));
const BuyerAccessRequest = lazy(() => import("./pages/customer/BuyerApp.tsx").then((module) => ({ default: module.BuyerAccessRequest })));
const BuyerLogin = lazy(() => import("./pages/BuyerLogin.tsx"));
const StaffLogin = lazy(() => import("./pages/StaffLogin.tsx"));
const SecurityMfa = lazy(() => import("./pages/SecurityMfa.tsx"));
const SecurityWaExceptions = lazy(() => import("./pages/SecurityWaExceptions.tsx"));

const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboard.tsx"));
const AdminClients = lazy(() => import("./pages/admin/AdminClients.tsx"));
const AdminBoms = lazy(() => import("./pages/admin/AdminBoms.tsx"));
const Customer360Page = lazy(() => import("./pages/admin/Customer360Page.tsx"));
const AdminProducts = lazy(() => import("./pages/admin/AdminProducts.tsx"));
const AdminPricing = lazy(() => import("./pages/admin/AdminPricing.tsx"));
const CentralOrderPoolCommandCentre = lazy(() => import("./pages/admin/CentralOrderPoolCommandCentre.tsx"));
const AdminProduction = lazy(() => import("./pages/admin/AdminProduction.tsx"));
const AdminOperations = lazy(() => import("./pages/admin/AdminOperations.tsx"));
const AdminPackingDispatch = lazy(() => import("./pages/admin/AdminPackingDispatch.tsx"));
const AdminAccountsRelease = lazy(() => import("./pages/admin/AdminAccountsRelease.tsx"));
const AdminExceptions = lazy(() => import("./pages/admin/AdminExceptions.tsx"));
const AdminFinance = lazy(() => import("./pages/admin/AdminFinance.tsx"));
const AdminUsers = lazy(() => import("./pages/admin/AdminUsers.tsx"));
const AdminMOQ = lazy(() => import("./pages/admin/AdminMOQ.tsx"));
const AdminCurrency = lazy(() => import("./pages/admin/AdminCurrency.tsx"));
const AdminSupport = lazy(() => import("./pages/admin/AdminSupport.tsx"));
const FinanceComplaintLookup = lazy(() => import("./pages/admin/AdminSupport.tsx").then((module) => ({ default: module.FinanceComplaintLookup })));
const AdminSettings = lazy(() => import("./pages/admin/AdminSettings.tsx"));
const AdminAudit = lazy(() => import("./pages/admin/AdminAudit.tsx"));
const OperationsController = lazy(() => import("./pages/admin/OperationsController.tsx"));
const AdminSecurityGate = lazy(() => import("./pages/admin/AdminSecurityGate.tsx"));
const AdminInventory = lazy(() => import("./pages/admin/AdminInventory.tsx"));
const AdminLogistics = lazy(() => import("./pages/admin/AdminLogistics.tsx"));
const SalesDashboard = lazy(() => import("./pages/sales/SalesDashboard.tsx"));
const SalesPerformanceHub = lazy(() => import("./pages/admin/SalesPerformanceHub.tsx"));
const AdminNotifications = lazy(() => import("./pages/admin/AdminNotifications.tsx"));
const AdminMerchandising = lazy(() => import("./pages/admin/AdminMerchandising.tsx"));
const AdminCatalogueSyncStatus = lazy(() => import("./pages/admin/AdminCatalogueSyncStatus.tsx"));
const AdminGiftingEnquiries = lazy(() => import("./pages/admin/AdminGiftingEnquiries.tsx"));
const ApprovalInbox = lazy(() => import("./pages/admin/ApprovalInbox.tsx"));
const OrderManagement = lazy(() => import("./pages/admin/OrderManagement.tsx"));
const FactoryTVModule = lazy(() => import("./components/FactoryTVModule.tsx"));
const AssemblyManagement = lazy(() => import("./pages/admin/AssemblyManagement.tsx"));
const PackingTV = lazy(() => import("./pages/admin/PackingTV.tsx"));
const DispatchWallTV = lazy(() => import("./pages/admin/DispatchWallTV.tsx"));
const PackingFloor = lazy(() => import("./pages/admin/PackingFloor.tsx"));
const ReadyGoodsStore = lazy(() => import("./pages/admin/ReadyGoodsStore.tsx"));
const ReadyGoodsTV = lazy(() => import("./pages/admin/ReadyGoodsTV.tsx"));
const RgsDayClose = lazy(() => import("./pages/admin/RgsDayClose.tsx"));
const RgsReports = lazy(() => import("./pages/admin/RgsReports.tsx"));
const RgsStockPosition = lazy(() => import("./pages/admin/RgsStockPosition.tsx"));
const RgsProductionDemandPlanner = lazy(() => import("./pages/admin/RgsProductionDemandPlanner.tsx"));
const ThirdPartyPackingMaterialCatalogue = lazy(() => import("./pages/admin/ThirdPartyPackingMaterialCatalogue.tsx"));
const DispatchManagement = lazy(() => import("./pages/admin/DispatchManagement.tsx"));
const DisplayManagement = lazy(() => import("./pages/admin/DisplayManagement.tsx"));
const TargetVsActual = lazy(() => import("./pages/admin/TargetVsActual.tsx"));
const ThirdPartyStore = lazy(() => import("./pages/admin/ThirdPartyStore.tsx"));
const VerificationWarRoom = lazy(() => import("./pages/admin/VerificationWarRoom.tsx"));
const AdminAnnouncements = lazy(() => import("./pages/admin/AdminAnnouncements.tsx"));
const OperatorInbox = lazy(() => import("./pages/OperatorInbox.tsx"));
const FinanceReleaseBoard = lazy(() => import("./pages/admin/FinanceReleaseBoard.tsx"));
const FinanceGovernanceBoard = lazy(() => import("./pages/admin/FinanceGovernanceBoard.tsx"));
const StoreCoordination = lazy(() => import("./pages/admin/StoreCoordination.tsx"));
const LabelCommandCenter = lazy(() => import("./pages/admin/LabelCommandCenter.tsx"));
const CustomerTimelinePreview = lazy(() => import("./pages/admin/CustomerTimelinePreview.tsx"));
const OperationalGlobalSearch = lazy(() => import("./pages/admin/OperationalGlobalSearch.tsx"));
const InventoryCommandCenter = lazy(() => import("./pages/admin/InventoryCommandCenter.tsx"));
const InventoryReceiving = lazy(() => import("./pages/admin/InventoryReceiving.tsx"));
const InventoryBins = lazy(() => import("./pages/admin/InventoryBins.tsx"));
const DepartmentHead = lazy(() => import("./pages/admin/DepartmentHead.tsx"));
const OutletBooking = lazy(() => import("./pages/OutletBooking.tsx"));
const OutletBookings = lazy(() => import("./pages/admin/OutletBookings.tsx"));
const CartonExplorer = lazy(() => import("./pages/admin/CartonExplorer.tsx"));
const ReservationBoard = lazy(() => import("./pages/admin/ReservationBoard.tsx"));
const InventoryRiskBoard = lazy(() => import("./pages/admin/InventoryRiskBoard.tsx"));
const ScanTimeline = lazy(() => import("./pages/admin/ScanTimeline.tsx"));
const LiveWorkQueues = lazy(() => import("./pages/admin/LiveWorkQueues.tsx"));
const EntityGraphExplorer = lazy(() => import("./pages/admin/EntityGraphExplorer.tsx"));
const QueueExecutionPreview = lazy(() => import("./pages/admin/QueueExecutionPreview.tsx"));
const BarcodeExecutionPreview = lazy(() => import("./pages/admin/BarcodeExecutionPreview.tsx"));
const ThreePgsProcurementQueue = lazy(() => import("./pages/admin/ThreePgsProcurementQueueComposition.tsx"));
const ThreePgsSatelliteVisibility = lazy(() => import("./pages/admin/ThreePgsSatelliteVisibility.tsx"));
const ThreePgsMobileUrgent = lazy(() => import("./pages/admin/ThreePgsMobileUrgent.tsx"));
const ThreePgsTV = lazy(() => import("./pages/admin/ThreePgsTV.tsx"));
const CmdRoomTV = lazy(() => import("./pages/admin/CmdRoomTV.tsx"));
const ProductIntelligencePrototype = lazy(
  () => import("./pages/admin/ProductIntelligencePrototype.tsx"),
);
const ExecutionCommandCenter = lazy(() => import("./pages/admin/ExecutionCommandCenter.tsx"));
const ManagementCommandCenter = lazy(() => import("./pages/admin/ManagementCommandCenterView.tsx"));
const IntelligenceOverview = lazy(() => import("./pages/admin/intelligence/IntelligenceOverview.tsx"));
const IntelligenceOrdersRisk = lazy(() => import("./pages/admin/intelligence/IntelligenceOrdersRisk.tsx"));
const IntelligenceFinanceCollections = lazy(
  () => import("./pages/admin/intelligence/IntelligenceFinanceCollections.tsx"),
);
const IntelligenceProductionInventory = lazy(
  () => import("./pages/admin/intelligence/IntelligenceProductionInventory.tsx"),
);
const IntelligenceTraceDispatch = lazy(() => import("./pages/admin/intelligence/IntelligenceTraceDispatch.tsx"));
const IntelligenceWhatsAppSupport = lazy(
  () => import("./pages/admin/intelligence/IntelligenceWhatsAppSupport.tsx"),
);
const IntelligenceComplianceGovernance = lazy(
  () => import("./pages/admin/intelligence/IntelligenceComplianceGovernance.tsx"),
);
const AppverseLaunch = lazy(() => import("./pages/admin/AppverseLaunch.tsx"));
const AppverseLaunchHandoff = lazy(() => import("./pages/admin/AppverseLaunchHandoff.tsx"));
const ExecutionRiskBoard = lazy(() => import("./pages/admin/ExecutionRiskBoard.tsx"));
const ExecutionBottlenecks = lazy(() => import("./pages/admin/ExecutionBottlenecks.tsx"));
// ProductionExecutionBoard / AssemblyExecutionBoard / ReadyGoodsExecutionBoard
// and DispatchExecutionBoard are no longer routed -- their routes now redirect
// to the governed canonical surfaces (see the execution/* <Route> comments
// below); the components themselves are left in place, unrouted, rather
// than deleted, since DepartmentExecutionBoard is shared with the remaining
// execution boards still in service.
const ThirdPartyExecutionBoard = lazy(() => import("./pages/admin/execution/ThirdPartyExecutionBoard.tsx"));
const RetailExecutionBoard = lazy(() => import("./pages/admin/execution/RetailExecutionBoard.tsx"));
const ComplaintsExecutionBoard = lazy(() => import("./pages/admin/execution/ComplaintsExecutionBoard.tsx"));
const DispatchReadinessBoard = lazy(() => import("./pages/admin/DispatchReadinessBoard.tsx"));
const DispatchCompletionBoard = lazy(() => import("./pages/admin/DispatchCompletionBoard.tsx"));
const DispatchFinalizationBoard = lazy(() => import("./pages/admin/DispatchFinalizationBoard.tsx"));
const StockFinalizationBoard = lazy(() => import("./pages/admin/StockFinalizationBoard.tsx"));
const GoldenChainOperatorWizard = lazy(() => import("./pages/admin/GoldenChainOperatorWizard.tsx"));

const ADMIN_ONLY_ROLES = ["SUPER_ADMIN", "ADMIN"];

const ADMIN_STAFF_ROLES = [
  ...ADMIN_ONLY_ROLES,
  "FINANCE_HEAD", "FINANCE_EXEC",
  "OPERATIONS_MANAGER", "PRODUCTION_MANAGER",
  "HOD_ARABIC", "HOD_FUSION", "HOD_CHOCOLATE", "HOD_BAKERY", "HOD_NUTS", "HOD_ASSEMBLY", "HOD_DRAGEES", "HOD_DATES",
  "STORE_INCHARGE", "DISPATCH_MANAGER", "DISPATCH_INCHARGE", "SECURITY_CONTROL",
  "SUPPORT_EXECUTIVE",
  "DISPATCH_HEAD", "ASSEMBLY_MANAGER", "PACKING_SUPERVISOR",
  "STORE_READY_GOODS", "STORE_3RD_PARTY", "GATE_SECURITY", "RGS_ADMIN",
  "PROD_ARABIC_SWEETS", "PROD_CHOCOLATE", "PROD_DRAGEES", "PROD_FUSION", "PROD_DATES", "PROD_BAKERY", "PROD_NUTS",
  "TV_DISPLAY", "TV_ASSEMBLY", "TV_READY",
  "CATALOGUE_CONTRIBUTOR",
];

/** Dispatch/packing floor roles must not access the production handheld war room by URL. */
const OPERATIONS_CONTROLLER_ROLES = ADMIN_STAFF_ROLES.filter(
  (role) => !["DISPATCH_MANAGER", "DISPATCH_INCHARGE", "DISPATCH_HEAD", "PACKING_SUPERVISOR"].includes(role),
);

/** Heads of production departments and those over them. */
const DEPARTMENT_HEAD_ROLES = OPERATIONS_CONTROLLER_ROLES.filter(
  (role) => role.startsWith("HOD_") || ["SUPER_ADMIN", "ADMIN", "OPERATIONS_MANAGER", "PRODUCTION_MANAGER"].includes(role),
);

/** Mirrors Core's packing_floor_can('view') in migration 20261224200000. Core decides again on every call. */
const SALES_DASHBOARD_ROLES = [...ADMIN_ONLY_ROLES, "SALES_EXECUTIVE"];

const queryClient = new QueryClient();

const AuthSpinner = () => (
  <div className="min-h-screen bg-background flex items-center justify-center">
    <div
      className="w-8 h-8 border-2 border-t-transparent rounded-full animate-spin"
      style={{ borderColor: "#C5A059", borderTopColor: "transparent" }}
    />
  </div>
);

/**
 * Scoped crash containment for /admin child routes. A pathless layout route
 * (no `path`, so no route/URL change) sitting between AdminLayout's <Outlet />
 * and each individual admin screen — a crash inside one screen is caught here
 * instead of bubbling to the app-root ErrorBoundary, so the admin sidebar/nav
 * (rendered by AdminLayout, an ancestor of this boundary) stays usable.
 */
const AdminRouteBoundary = () => {
  const location = useLocation();
  return (
    <ErrorBoundary key={location.pathname + location.search} fallbackTitle="This admin screen crashed">
      <Outlet />
    </ErrorBoundary>
  );
};

/**
 * Decide where an authenticated user with no resolved staff role should land.
 * Central is admin-only now — any account that isn't a recognized staff role
 * (unresolved, pending, or a buyer/customer role) lands on the same
 * customer-app-redirect gate rather than a dedicated onboarding flow.
 */
function getUnresolvedDestination(_opts: {
  hasAppliedB2B: boolean;
  profileStatus: string | null;
  role: string | null;
}): "/buyer/access-request" {
  return "/buyer/access-request";
}

const RootGate = () => {
  const { user, loading: authLoading, role, companyId, profileReady, hasAppliedB2B, profileStatus } = useAuth();
  const normalizedRole = normalizeRole(role);

  if (authLoading || (user && !profileReady)) {
    return <AuthSpinner />;
  }

  if (!user) return <Navigate to="/login" replace />;

  if (normalizedRole && isStaffRole(normalizedRole)) {
    return <Navigate to={getRoleDestination(normalizedRole)} replace />;
  }

  if (!normalizedRole) {
    return <Navigate to={getUnresolvedDestination({ hasAppliedB2B, profileStatus, role: normalizedRole })} replace />;
  }

  if (isStorefrontRole(normalizedRole) && !companyId) {
    return <Navigate to={getUnresolvedDestination({ hasAppliedB2B, profileStatus, role: normalizedRole })} replace />;
  }

  return <Navigate to={getRoleDestination(normalizedRole)} replace />;
};

const CustomerAppRedirect = () => (
  <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
    <h1 className="text-xl font-bold">Oasis Baklawa</h1>
    <p className="max-w-sm text-sm text-muted-foreground">
      This is the Oasis Baklawa Admin Web. Customers should continue in the Oasis Baklawa mobile app to browse,
      order, and track deliveries. Staff without admin access should contact their administrator.
    </p>
    <Link to="/buyer/access-request" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Request Buyer access</Link>
  </div>
);

/** Screens outside the admin shell name their browser tab from their own heading. */
function PageTitle() {
  const [root] = useState(() => document.getElementById("root"));
  useTitleFromHeading(root);
  return null;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ErrorBoundary fallbackTitle="Application connection interrupted">
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <PageTitle />
        <BrowserRouter>
          <AuthProvider>
            <LanguageProvider>
              <CurrencyProvider>
                <AuthErrorListener />
                <Suspense fallback={<AuthSpinner />}>
                <Routes>
                  <Route path="/splash" element={<Splash />} />
                  <Route path="/operations-controller" element={<ProtectedRoute><RoleProtectedRoute allowedRoles={[...OPERATIONS_CONTROLLER_ROLES]}><OperationsController /></RoleProtectedRoute></ProtectedRoute>} />
                  <Route path="/department-head" element={<ProtectedRoute><RoleProtectedRoute allowedRoles={[...DEPARTMENT_HEAD_ROLES]}><DepartmentHead /></RoleProtectedRoute></ProtectedRoute>} />
                  <Route path="/outlet" element={<ProtectedRoute><RoleProtectedRoute allowedRoles={["OUTLET_MANAGER"]}><OutletBooking /></RoleProtectedRoute></ProtectedRoute>} />
                  <Route path="/sales/packing-booking" element={<ProtectedRoute><RoleProtectedRoute allowedRoles={["SALES_EXECUTIVE", "SALES_MANAGER", "SALES_EXEC", "SALES"]}><OutletBooking /></RoleProtectedRoute></ProtectedRoute>} />
                  <Route path="/packing-floor" element={<ProtectedRoute><RoleProtectedRoute allowedRoles={PACKING_FLOOR_ROLES}><PackingFloor /></RoleProtectedRoute></ProtectedRoute>} />
                  <Route path="/security/mfa" element={<ProtectedRoute><RoleProtectedRoute allowedRoles={[...AUTHENTICATOR_ROLES]}><SecurityMfa /></RoleProtectedRoute></ProtectedRoute>} />
                  <Route path="/security/wa-exceptions" element={<ProtectedRoute><RoleProtectedRoute allowedRoles={["SUPER_ADMIN"]}><SecurityWaExceptions /></RoleProtectedRoute></ProtectedRoute>} />
                  <Route path="/security-gate" element={<ProtectedRoute><RoleProtectedRoute allowedRoles={[...SECURITY_GATE_ALLOWED_ROLES]}><AdminSecurityGate /></RoleProtectedRoute></ProtectedRoute>} />
                  <Route path="/" element={<RootGate />} />
                  <Route path="/customer-app-redirect" element={<CustomerAppRedirect />} />
                  <Route path="/buyer/access-request" element={<BuyerAccessRequest />} />
                  <Route
                    path="/buyer/*"
                    element={
                      <ProtectedRoute>
                        <RoleProtectedRoute allowedRoles={["B2B_BUYER", "SPECIAL_BUYER", "HORECA_BUYER", "WHOLESALE_BUYER", "BULK_BUYER", "BUYER", "CLIENT", "CUSTOMER_USER"]}>
                          <BuyerApp />
                        </RoleProtectedRoute>
                      </ProtectedRoute>
                    }
                  />
                  <Route path="/login" element={<StaffLogin />} />
                  <Route path="/welcome" element={<AuthEntry />} />
                  <Route path="/buyer/login" element={<BuyerLogin />} />
                  <Route path="/staff/login" element={<StaffLogin />} />
                  <Route path="/reset-password" element={<ResetPassword />} />
                  <Route
                    path="/admin"
                    element={
                      <ProtectedRoute>
                        <RoleProtectedRoute allowedRoles={[...ADMIN_STAFF_ROLES]}>
                          <AdminLayout />
                        </RoleProtectedRoute>
                      </ProtectedRoute>
                    }
                  >
                  <Route element={<AdminRouteBoundary />}>
                    <Route index element={<AdminDashboard />} />
                    {/* Legacy bookmarks from older audits / docs */}
                    <Route path="customers" element={<Navigate to="/admin/clients" replace />} />
                    <Route path="assembly" element={<Navigate to="/admin/assembly-tasks" replace />} />
                    <Route path="finance/payments" element={<Navigate to="/admin/finance" replace />} />
                    <Route path="finance/invoices" element={<Navigate to="/admin/finance" replace />} />
                    <Route path="crm" element={<Navigate to="/admin/clients" replace />} />
                    <Route path="roles" element={<Navigate to="/admin/users" replace />} />
                    <Route path="clients/:companyId" element={<Customer360Page />} />
                    <Route path="clients" element={<AdminClients />} />
                    <Route path="approvals" element={<AdminClients />} />
                    <Route path="products" element={<AdminProducts />} />
                    <Route path="pricing" element={<ErrorBoundary fallbackTitle="Pricing Matrix crashed"><AdminPricing /></ErrorBoundary>} />
                    <Route path="orders" element={<Navigate to="/admin/central-pool" replace />} />
                    <Route path="production" element={<AdminProduction />} />
                    <Route path="operations" element={<AdminOperations />} />
                    <Route path="packing-dispatch" element={<AdminPackingDispatch />} />
                    <Route
                      path="accounts-release"
                      element={
                        <AdminModuleRoute moduleKey="accounts">
                          <AdminAccountsRelease />
                        </AdminModuleRoute>
                      }
                    />
                    <Route path="exceptions" element={<AdminExceptions />} />
                    <Route path="dispatch" element={<AdminPackingDispatch />} />
                    <Route
                      path="finance"
                      element={
                        <AdminModuleRoute moduleKey="finance">
                          <AdminFinance />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="finance-board"
                      element={
                        <AdminModuleRoute moduleKey="finance">
                          <FinanceReleaseBoard />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="finance-governance"
                      element={
                        <AdminModuleRoute moduleKey="finance_audit">
                          <FinanceGovernanceBoard />
                        </AdminModuleRoute>
                      }
                    />
                    <Route path="users" element={<AdminUsers />} />
                    <Route path="moq" element={<AdminMOQ />} />
                    <Route path="currency" element={<AdminCurrency />} />
                    <Route path="support" element={<AdminSupport />} />
                    <Route path={COMPLAINT_FINANCE_ROUTE} element={<FinanceComplaintLookup />} />
                    <Route path="operator-inbox" element={<WhatsAppPermissionRoute permission="wa.intake.read"><OperatorInbox /></WhatsAppPermissionRoute>} />
                    <Route path="whatsapp" element={<WhatsAppPermissionRoute permission="wa.intake.read"><OperatorInbox /></WhatsAppPermissionRoute>} />
                    <Route path="settings" element={<AdminSettings />} />
                    <Route path="audit" element={<AdminAudit />} />
                    <Route path="department" element={<Navigate to="/department-head" replace />} />
                    <Route path="inventory" element={<AdminInventory />} />
                    <Route path="logistics" element={<AdminLogistics />} />
                    <Route path="sales-hub" element={<SalesPerformanceHub />} />
                    <Route path="notifications" element={<AdminNotifications />} />
                    <Route path="heartbeat" element={<AdminDashboard />} />
                    <Route path="display-management" element={<DisplayManagement />} />
                    <Route path="merchandising" element={<AdminMerchandising />} />
                    <Route path="catalogue-sync" element={<AdminCatalogueSyncStatus />} />
                    <Route path="gifting-enquiries" element={<AdminGiftingEnquiries />} />
                    <Route path="catalogue-approvals" element={<ApprovalInbox />} />
                    <Route path="order-management" element={<OrderManagement />} />
                    <Route
                      path="central-pool"
                      element={
                        <AdminModuleRoute moduleKey="orders">
                          <CentralOrderPoolCommandCentre />
                        </AdminModuleRoute>
                      }
                    />
                    <Route path="cmd-war-room" element={<Navigate to="/admin/central-pool" replace />} />
                    <Route path="inventory-command-center" element={<Navigate to="/admin/ready-goods" replace />} />
                    <Route path="inventory-receiving" element={<InventoryReceiving />} />
                    <Route path="inventory-bins" element={<InventoryBins />} />
                    <Route path="carton-explorer" element={<CartonExplorer />} />
                    <Route path="reservation-board" element={<ReservationBoard />} />
                    <Route path="inventory-risk-board" element={<Navigate to="/admin/inventory" replace />} />
                    <Route path="scan-timeline" element={<ScanTimeline />} />
                    <Route path="assembly-tasks" element={<AssemblyManagement />} />
                    <Route path="boms/packaging" element={<AdminBoms key="packaging" kind="internal_bom" />} />
                    <Route path="boms/assembly" element={<AdminBoms key="assembly" kind="hamper_bom" />} />
                    <Route path="assembly-tv" element={<Navigate to="/tv/packing" replace />} />
                    <Route path="ready-goods" element={<ReadyGoodsStore />} />
                    <Route path="ready-goods-day-close" element={<RgsDayClose />} />
                    <Route path="ready-goods-reports" element={<RgsReports />} />
                    <Route path="ready-goods-stock" element={<RgsStockPosition />} />
                    <Route path="production-demand-planner" element={<RgsProductionDemandPlanner />} />
                    <Route path="3pgs-packing-material" element={<ThirdPartyPackingMaterialCatalogue />} />
                    <Route path="store-coordination" element={<StoreCoordination />} />
                    <Route path="label-command-center" element={<LabelCommandCenter />} />
                    <Route
                      path="customer-timeline-preview"
                      element={
                        <AdminModuleRoute moduleKey="cmd_war_room">
                          <CustomerTimelinePreview />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="operational-search"
                      element={
                        <AdminModuleRoute moduleKey="cmd_war_room">
                          <OperationalGlobalSearch />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="live-work-queues"
                      element={
                        <AdminModuleRoute moduleKey="cmd_war_room">
                          <LiveWorkQueues />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="entity-graph-explorer"
                      element={
                        <AdminModuleRoute moduleKey="cmd_war_room">
                          <EntityGraphExplorer />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="queue-execution-preview" element={<Navigate to="/admin/live-work-queues" replace />}
                    />
                    <Route
                      path="barcode-execution-preview" element={<Navigate to="/admin/golden-chain-operator" replace />}
                    />
                    <Route
                      path="product-intelligence-prototype" element={<Navigate to="/admin/products" replace />}
                    />
                    <Route
                      path="management-command-center"
                      element={
                        <AdminModuleRoute moduleKey="management_reporting">
                          <ManagementCommandCenter />
                        </AdminModuleRoute>
                      }
                    />
                    <Route path="appverse-launch" element={<AppverseLaunch />} />
                    <Route path="appverse-launch/handoff/:destinationKey" element={<AppverseLaunchHandoff />} />
                    <Route
                      path="intelligence"
                      element={
                        <AdminModuleRoute moduleKey="management_reporting">
                          <IntelligenceOverview />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="intelligence/orders-risk"
                      element={
                        <AdminModuleRoute moduleKey="management_reporting">
                          <IntelligenceOrdersRisk />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="intelligence/finance-collections"
                      element={
                        <AdminModuleRoute moduleKey="management_reporting">
                          <IntelligenceFinanceCollections />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="intelligence/production-inventory"
                      element={
                        <AdminModuleRoute moduleKey="management_reporting">
                          <IntelligenceProductionInventory />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="intelligence/trace-dispatch"
                      element={
                        <AdminModuleRoute moduleKey="management_reporting">
                          <IntelligenceTraceDispatch />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="intelligence/whatsapp-support"
                      element={
                        <AdminModuleRoute moduleKey="management_reporting">
                          <IntelligenceWhatsAppSupport />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="intelligence/compliance-governance"
                      element={
                        <AdminModuleRoute moduleKey="management_reporting">
                          <IntelligenceComplianceGovernance />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="execution-command-center" element={<Navigate to="/admin/live-work-queues" replace />}
                    />
                    <Route
                      path="execution-risk" element={<Navigate to="/admin/exceptions" replace />}
                    />
                    <Route
                      path="execution-bottlenecks" element={<Navigate to="/admin/live-work-queues" replace />}
                    />
                    {/*
                      execution/production, execution/assembly and
                      execution/ready-goods all read operational_queue_items,
                      a table with zero writers anywhere in
                      oasis-supabase-core's migration history for every
                      queue_type -- confirmed dead data by direct inspection.
                      Redirected to the real governed surfaces that read the
                      authoritative tables instead. execution/dispatch now
                      redirects to FACT-C3 /admin/dispatch-mgmt (Lane D).
                      execution/third-party redirects to the governed 3PGS
                      queue. execution/retail redirects to reservation-board;
                      execution/complaints redirects to support. Point86
                      quarantined operational_queue_items for all remaining
                      department queue reads.
                    */}
                    <Route path="execution/production" element={<Navigate to="/operations-controller" replace />} />
                    <Route path="execution/assembly" element={<Navigate to="/admin/assembly-tasks" replace />} />
                    <Route path="execution/ready-goods" element={<Navigate to="/admin/ready-goods" replace />} />
                    <Route path="execution/dispatch" element={<Navigate to="/admin/dispatch-mgmt" replace />} />
                    <Route
                      path="execution/third-party"
                      element={
                        <AdminModuleRoute moduleKey="orders">
                          <ThirdPartyExecutionBoard />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="execution/retail" element={<Navigate to="/admin/reservation-board" replace />}
                    />
                    <Route
                      path="execution/complaints" element={<Navigate to="/admin/support" replace />}
                    />
                    <Route path="rgs-tv" element={<Navigate to="/tv/rgs" replace />} />
                    <Route path="golden-chain-operator" element={<GoldenChainOperatorWizard />} />
                    <Route path="dispatch-readiness" element={<DispatchReadinessBoard />} />
                    <Route path="dispatch-completion" element={<DispatchCompletionBoard />} />
                    <Route path="dispatch-finalization" element={<DispatchFinalizationBoard />} />
                    <Route path="stock-finalization" element={<StockFinalizationBoard />} />
                    <Route
                      path="dispatch-mgmt"
                      element={
                        <AdminModuleRoute moduleKey="dispatch">
                          <DispatchManagement />
                        </AdminModuleRoute>
                      }
                    />
                    <Route path="dispatch-tv" element={<Navigate to="/tv/dispatch" replace />} />
                    <Route path="target-vs-actual" element={<TargetVsActual />} />
                    <Route path="3pcs-store" element={<ThirdPartyStore />} />
                    <Route
                      path="3pgs-procurement-queue"
                      element={
                        <AdminModuleRoute moduleKey="inventory">
                          <ThreePgsProcurementQueue />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="3pgs-outlet-bookings"
                      element={
                        <AdminModuleRoute moduleKey="inventory">
                          <OutletBookings />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="3pgs-visibility"
                      element={
                        <AdminModuleRoute moduleKey="inventory">
                          <ThreePgsSatelliteVisibility />
                        </AdminModuleRoute>
                      }
                    />
                    <Route
                      path="3pgs-mobile-urgent"
                      element={
                        <AdminModuleRoute moduleKey="inventory">
                          <ThreePgsMobileUrgent />
                        </AdminModuleRoute>
                      }
                    />
                    <Route path="3pgs-tv" element={<Navigate to="/tv/3pgs" replace />} />
                    <Route path="verification" element={<Navigate to="/admin/live-work-queues" replace />} />
                    <Route path="announcements" element={<AdminAnnouncements />} />
                  </Route>
                  </Route>
                  <Route
                    path="/sales/dashboard"
                    element={
                      <ProtectedRoute>
                        <RoleProtectedRoute allowedRoles={SALES_DASHBOARD_ROLES}>
                          <SalesDashboard />
                        </RoleProtectedRoute>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/sales/clients/:companyId"
                    element={
                      <ProtectedRoute>
                        <RoleProtectedRoute allowedRoles={SALES_DASHBOARD_ROLES}>
                          <Customer360Page variant="sales" />
                        </RoleProtectedRoute>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/sales/3pgs-visibility"
                    element={
                      <ProtectedRoute>
                        <RoleProtectedRoute allowedRoles={["SALES_EXECUTIVE"]}>
                          <ThreePgsSatelliteVisibility />
                        </RoleProtectedRoute>
                      </ProtectedRoute>
                    }
                  />
                  <Route path="/tv/arabic-sweets" element={<TvDeviceRoute group="ARABIC_SWEETS" staffRoles={["HOD_ARABIC", "PROD_ARABIC_SWEETS", "SUPER_ADMIN", "ADMIN"]}><FactoryTVModule category="Arabic Sweets" departmentFilter="Arabic Sweets" title="Arabic Sweets Line" /></TvDeviceRoute>} />
                  {/* Chocolates & Confectionery TV also serves Dragees staff -- owner's
                      six-TV estate (Central issue #368) folds Dragees into Chocolates &
                      Confectionery rather than giving it its own screen. FactoryTVModule's
                      departmentFilter matches by TV group (productProductionDepartments.ts),
                      so "Chocolates" already includes dragees-labelled jobs/products. */}
                  <Route path="/tv/chocolate" element={<TvDeviceRoute group="CHOCOLATES_CONFECTIONERY" staffRoles={["HOD_CHOCOLATE", "PROD_CHOCOLATE", "HOD_DRAGEES", "PROD_DRAGEES", "SUPER_ADMIN", "ADMIN"]}><FactoryTVModule category="Chocolate" departmentFilter="Chocolates" title="Chocolate Line" /></TvDeviceRoute>} />
                  {/* Legacy standalone Dragees TV bookmark/kiosk config -- redirect rather
                      than leave an unreachable route (six-TV estate has no Dragees TV). */}
                  <Route path="/tv/dragees" element={<Navigate to="/tv/chocolate" replace />} />
                  {/* Fusion Sweets TV also serves Dates staff -- owner's six-TV estate
                      (Central issue #368) folds Dates into Fusion Sweets rather than
                      giving it its own screen. FactoryTVModule's departmentFilter
                      matches by TV group (productProductionDepartments.ts), so
                      "Fusion Sweets" already includes dates-labelled jobs/products. */}
                  <Route path="/tv/fusion" element={<TvDeviceRoute group="FUSION_SWEETS" staffRoles={["HOD_FUSION", "PROD_FUSION", "HOD_DATES", "PROD_DATES", "SUPER_ADMIN", "ADMIN"]}><FactoryTVModule category="Fusion Sweets" departmentFilter="Fusion Sweets" title="Fusion Sweets Line" /></TvDeviceRoute>} />
                  <Route path="/tv/bakery" element={<TvDeviceRoute group="BAKERY" staffRoles={["HOD_BAKERY", "PROD_BAKERY", "SUPER_ADMIN", "ADMIN"]}><FactoryTVModule category="Bakery" departmentFilter="Bakery" title="Bakery Line" /></TvDeviceRoute>} />
                  <Route path="/tv/nuts" element={<TvDeviceRoute group="SEASONED_NUTS_MIXES" staffRoles={["HOD_NUTS", "PROD_NUTS", "SUPER_ADMIN", "ADMIN"]}><FactoryTVModule category="Seasoned Nuts" departmentFilter="Nuts Roasting" title="Nuts & Dry Fruits Line" /></TvDeviceRoute>} />
                  {/* RGS is the sixth TV in the owner's six-TV estate (Central issue #368),
                      alongside the five production TVs above -- previously ReadyGoodsTV was
                      only reachable inside the full authenticated /admin shell
                      (the old admin address), which is not kiosk-appropriate for a wall-mounted
                      dedicated display. This route gives it the same top-level, chrome-free
                      pattern as /tv/arabic-sweets etc.; /admin/rgs-tv now redirects here
                      unchanged for in-app admin navigation. */}
                  <Route path="/tv/rgs" element={<TvDeviceRoute group="RGS" staffRoles={["STORE_READY_GOODS", "RGS_ADMIN", "TV_READY", "SUPER_ADMIN", "ADMIN"]}><ReadyGoodsTV /></TvDeviceRoute>} />
                  <Route path="/tv/packing" element={<TvDeviceRoute group="PACKING_ASSEMBLY" staffRoles={["HOD_ASSEMBLY", "ASSEMBLY_MANAGER", "PACKING_SUPERVISOR", "OPERATIONS_MANAGER", "SUPER_ADMIN", "ADMIN"]}><PackingTV /></TvDeviceRoute>} />
                  <Route path="/tv/dispatch" element={<TvDeviceRoute group="DISPATCH" staffRoles={["DISPATCH_HEAD", "DISPATCH_MANAGER", "DISPATCH_INCHARGE", "OPERATIONS_MANAGER", "SUPER_ADMIN", "ADMIN"]}><DispatchWallTV /></TvDeviceRoute>} />
                  <Route path="/tv/3pgs" element={<RoleProtectedRoute allowedRoles={["STORE_3RD_PARTY", "OPERATIONS_MANAGER", "TV_3PGS", "SUPER_ADMIN", "ADMIN"]}><ThreePgsTV /></RoleProtectedRoute>} />
                  <Route path="/tv/cmd" element={<RoleProtectedRoute allowedRoles={["OPERATIONS_MANAGER", "SUPER_ADMIN", "ADMIN"]}><CmdRoomTV /></RoleProtectedRoute>} />
                  <Route path="*" element={<NotFound />} />
                </Routes>
                </Suspense>
              </CurrencyProvider>
            </LanguageProvider>
          </AuthProvider>
        </BrowserRouter>
      </TooltipProvider>
    </ErrorBoundary>
  </QueryClientProvider>
);

export default App;
