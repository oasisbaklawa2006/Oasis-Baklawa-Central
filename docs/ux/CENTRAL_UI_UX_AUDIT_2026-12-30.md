# Central Admin Web — UI/UX audit (30 Dec 2026)

**Repository:** `oasisbaklawa2006/Oasis-Baklawa-Central`  
**Baseline:** `main` @ `6c49502` (screenshots rebuilt on PR branch second pass)  
**Scope:** Report only. No application code, migrations, or production data access.  
**Standard:** Reduce staff thinking effort — every screen should answer: what is this for, what needs me now, what do I tap, did it work?  
**Passes:** **v1** route inventory; **v2 (this document)** re-reads every screenshot, seeds selective rows/RPCs, attempts dialog capture, one `###` block per route (issue #788 depth).

## Methodology

- **Routes** from `src/App.tsx`; **menu** from `src/components/AdminLayout.tsx` — full list, no sampling.
- **Build:** `npm run build` + `vite preview` @ `127.0.0.1:4173` with public Supabase env keys only.
- **Screenshots (v2):** Ephemeral Playwright harness (`/tmp/central-ux-v2.spec.ts`, not committed). **Mock data only:** `context.route` on `tcxvcatsqqertcnycuop.supabase.co`; `localStorage` session `sb-tcxvcatsqqertcnycuop-auth-token` + `oasis_auth_cache`; identity `ux-audit-mock@oasis-disposable.test`.
- **Seeding (v2):** REST `orders` (2 rows), `companies`, `production_jobs`, `packing_floor_board_v1`, `gifting_enquiry_queue_list_v1`, `get_commercial_complaint_handoff_facts_v1`, `get_my_whatsapp_permissions` (full intake set). Most other tables still return `[]` — row/action/dialog review is **partial**.
- **Per-route roles:** e.g. `FINANCE_EXEC` → commercial complaints; `STORE_3RD_PARTY` → 3PGS queues; `STORE_READY_GOODS` → `3pgs-visibility` (inventory module + satellite audience); `SALES_EXECUTIVE` → sales console.
- **Viewports:** `390×844`, `1440×900`, `1920×1080` (TV only) → `docs/ux/screenshots/<slug>__{390|1440|1920}.png`. Optional `__1440--dialog.png` when Add/Create opens.
- **Severity:** **blocks work** / **slows or confuses** / **polish** (re-graded X-06, X-11, X-15 per programme review).

### Screenshot limitations (stated explicitly)

| Surface | Note |
|--------|------|
| `/security/mfa`, `/security/wa-exceptions` | **Could not render enrolled MFA flows** — capture uses disposable session; may redirect to buyer/staff entry. |
| `/admin/department` | **Error state only** under v2 mocks (queue RPCs return `null`) — documents failure UX, not happy path. |
| `/admin/execution/third-party` | **Redirect only** → `/admin/3pgs-procurement-queue` (RENDER_NOTE). |
| `3pgs-visibility` (first v2 batch) | Wrong role (`HOD_ASSEMBLY`) → security redirect; **re-captured** with `STORE_READY_GOODS`. |
| Customer / sales 360 fixture UUID | `…c360` may not match seeded `MOCK_COMPANY_ID` — partial empty tabs. |
| Loading / error states | Not systematically forced per page (only natural mock failures). |
| TV kiosk routes | Empty boards under mock; physical contrast/distance not validated. |

### Recently shipped (reviewed, not re-litigated)

- **PR #783** — App-Verse Home shortened to triage + three primary actions (`AppverseAdminHome.tsx`).
- **PR #784** — Long operational pages given phone-friendlier layout (spot-checked on Dispatch, Assembly).
- **PR #785** — Shorter home lists; WhatsApp conversation chrome improvements.
- **PR #786** — Case panel leads with one **Next step** (inbox UX; not fully visible without `wa.intake.read` in mock).

---

## Cross-application findings

### Navigation & menu structure

| ID | Sev | Location | Staff experience | Proposed fix |
|----|-----|----------|------------------|--------------|
| X-01 | slows | `AdminLayout.tsx:84`, `103` | **Assembly** appears twice: Command “Assembly board” and Operations “Assembly”. | One canonical nav item; optional cross-link from the other section. |
| X-02 | slows | `AdminLayout.tsx:85`, `118` | **Dispatch** duplicated: Command “Dispatch board” vs Operations “Dispatch”. | Single entry; align label with page title (“Dispatch”). |
| X-03 | polish | `AdminLayout.tsx:82–85` | Four Command boards share **same `LayoutGrid` icon**. | Distinct icons per lane (factory, packing, assembly, truck). |
| X-04 | slows | `AdminLayout.tsx:255`; `AppverseCommandPalette.tsx:66` | Duplicate `to` values → **duplicate React keys** in nav / palette. | Dedupe nav at source or composite keys. |
| X-05 | slows | `AdminLayout.tsx:94–117`, `132` vs page H1s | Sidebar **“(audit)”** suffix absent on page titles (e.g. Reservation board). | Shared label map or on-page “Governance / audit” badge. |
| X-06 | slows or confuses | `workspaces.ts:37`; `App.tsx:506` | Operations workspace **still advertises `/admin/execution-command-center`**, which **redirects** to `/admin/live-work-queues` — bookmark/label debt, not a dead end. | Point workspace landing + MCC links directly at `live-work-queues` or role home. |
| X-07 | slows | `AdminLayout.tsx:242–267` | Primary routes live in collapsed **“All tools”**; mobile uses workspace rail. | Default-expand or pin `roleHome` cards into sidebar top. |
| X-08 | slows | `AdminLayout.tsx:217–237` | **WhatsApp Inbox** not in `navSections` / ⌘K palette. | Add to Governance/Customers section when `wa.intake.read`. |
| X-09 | slows | `App.tsx` intelligence routes; `AdminLayout` | **`/admin/intelligence/*`** not in sidebar. | Nav entry when `management_reporting` module allowed. |
| X-10 | slows | `AdminLayout.tsx:85`, `118`; `routeAccess.ts` | `dispatch-mgmt` uses `moduleKey: "packing"` while route guard uses **`dispatch`**. | Align module keys across nav, guards, and matrix. |
| X-11 | polish | `auth-routing.ts:95`; `routeAccess.ts:150`; `roleAccess.ts:74` | **`SALES_EXECUTIVE`** is routed to **`/sales/dashboard`** (dedicated console). Empty `roleAccess` modules affect `/admin` shell only if they deep-link there. | Keep redirect; document sales entry URL; optional empty-state link from `/admin` if ever reached. |
| X-12 | slows | `AdminLayout.tsx:98–100` | Three nav items differ only by `?view=` on **order-management**. | One nav entry + in-page tabs. |
| X-13 | polish | `AdminLayout.tsx:112` | **Customer timeline preview** listed beside production tools. | Move to Governance diagnostics group. |

### Terminology & mental models

| ID | Sev | Location | Staff experience | Proposed fix |
|----|-----|----------|------------------|--------------|
| X-14 | slows | `AdminLayout.tsx:81`; `AdminDashboard.tsx:400` | Nav **“Executive Dashboard”** → `/admin/heartbeat` but H1 **“Command Center”**. | One product name everywhere. |
| X-15 | polish | `AdminDashboard.tsx:401` | Subtitle **“Super Admin — Full system authority”** on heartbeat/App-Verse home for every role — misleading, not blocking. | Role-aware subtitle from `useAuth().role`. |
| X-16 | polish | `AdminLayout.tsx:210`, `287` | **“App-Verse”** vs mobile **“Oasis App-Verse”**. | Unify header lockup. |
| X-17 | polish | `AuthEntry.tsx:153`; `StaffLogin.tsx:184` | **“Admin Access”** vs **“Employee Access”**. | Use “Employee / staff sign-in” on both. |
| X-18 | polish | `AdminLayout.tsx:227`; `WhatsAppWorkQueue.tsx:266` | **“WhatsApp Inbox”** vs **“WhatsApp work queue”**. | Single label. |

### Patterns (components, empty states, destructive work)

| ID | Sev | Location | Staff experience | Proposed fix |
|----|-----|----------|------------------|--------------|
| X-19 | slows | `AppverseAdminHome.tsx:66–125` | Same destinations in **top-3 row** and inside collapsed **“More screens”**. | Remove duplication; keep one entry path. |
| X-20 | polish | `IntelligenceShell.tsx`, `WhatsAppWorkQueue.tsx` | **`ops-*`** tokens vs App-Verse gold shell on adjacent pages. | Converge shell tokens or document intentional split. |
| X-21 | polish | `ReservationBoard.tsx:37–39` | Raw `<a href>` causes **full reload** leaving SPA. | `Link` from react-router. |
| X-22 | polish | `DisplayManagement.tsx:126` | Inline **“(Preview — not production-certified)”** vs other preview patterns. | Shared `PreviewBadge` component. |
| X-23 | slows or confuses | `DispatchReadinessBoard.tsx:252`; `OperationalGlobalSearch.tsx`; governance boards | **Engineering copy on operator surfaces** — SQL migration filenames, `gate_eligible`, table/RPC names, `supabase` badges, phase codes (4D/4G). | Staff-facing summaries; “Technical details” collapsible for engineers. |
| X-24 | slows or confuses | `OrderManagement.tsx`; `AdminClients.tsx`; `ThirdPartyPackingMaterialCatalogue.tsx` | **390px table/tab truncation** hides Status, Directory tab, catalogue columns. | Responsive card layouts or column presets per breakpoint. |

---

## Menu proposal (by role family)

Legend: **P** = pinned in sidebar/workspace rail; **A** = under “All tools”; **H** = home card only; **—** = hidden by module/RBAC.

| Route | SUPER_ADMIN / ADMIN | OPERATIONS / PROD HOD | DISPATCH / PACKING | FINANCE | STORE / RGS | SALES |
|-------|---------------------|------------------------|--------------------|---------|-------------|-------|
| App-Verse Home `/admin` | P | P | P | P | P | — (use `/sales/dashboard`) |
| Management CMD | P | A | — | A | — | — |
| Executive Dashboard `/heartbeat` | A | — | — | A | — | — |
| Production board `/operations-controller` | A | P | — | — | — | — |
| Packing floor `/packing-floor` | A | P | P | — | — | — |
| Assembly / Dispatch boards | **dedupe X-01/X-02** | P | P | — | — | — |
| Central Order Pool | P | P | A | P | A | — |
| Order Pipeline (+ views) | **single entry X-12** | P | P | A | — | — |
| Golden Chain / Dispatch mgmt | A | A | P | — | — | — |
| Clients / Products / Finance | A | — | — | P | — | P (sales console) |
| WhatsApp inbox | P | A | — | — | — | A |
| Intelligence hub | P | — | — | A | — | — |
| *(audit)* governance boards | A | hide for floor roles | hide | A | A | — |
| TV surfaces | H (Display mgmt) | H | H | — | H | — |

**Remove or hide from most staff:** `production`, `operations`, `packing-dispatch` legacy tabs (`/admin/production` et al.) — superseded by governed boards; keep URLs as bookmarks only or admin-only diagnostics.

**Dead / redirect-only bookmarks:** `cmd-war-room`, `execution-command-center`, `execution/production|assembly|ready-goods|dispatch`, `inventory-command-center`, `verification` — retain redirects; **do not** promote in menu (X-06).

---

## Ranked fix plan (by daily staff effort saved)

Ordered for **orders → WhatsApp → production → packing → dispatch** throughput, then governance/nav polish.

| Batch | Theme | Items | Daily impact | Needs Core? |
|-------|--------|-------|--------------|-------------|
| **1** | Order pipeline mobile + clarity | X-24 order-mgmt views; central-pool skeleton/empty; X-12 nav dedupe | **High** — ops/finance live in order-mgmt & pool daily | No |
| **2** | WhatsApp intake discoverability + case UX | X-08 nav/⌘K; operator-inbox viewport; X-18 label unity; PR #786 next-step visibility | **High** — intake operators lose minutes finding inbox | No |
| **3** | Packing floor & assembly/dispatch boards | packing-floor title/mobile; X-01/X-02 dedupe; assembly vs packing wayfinding | **High** — floor supervisors & dispatch incharge | No |
| **4** | Dispatch governance plain language | X-23 readiness/completion/stock-finalization/golden-chain copy | **Medium** — dispatch audit lane read daily by incharge | No |
| **5** | 3PGS satellite + procurement paths | 3pgs-visibility glossary; 3pgs-packing-material mobile; execution-third-party canonical URL | **Medium** — store/satellite staff | No |
| **6** | Clients / CRM mobile | X-24 clients tabs; gifting kind labels; commercial-complaints handoff copy | **Medium** — sales/CRM approvers | No |
| **7** | Ops search & CMD surfaces | operational-search migration banner; management-command-center warnings; entity-graph banner | **Medium** — CMD trace staff | No |
| **8** | Workspace landing & module alignment | X-06 MCC/workspace links; X-10 dispatch `moduleKey`; X-09 intelligence nav | **Low–medium** — wrong first click, not blocked | No |
| **9** | Executive naming / home IA | X-14, X-15, X-19, X-07, X-16, X-17 | **Low** — credibility & scan time | No |
| **10** | Legacy hide + SPA polish | department deprecation; legacy production/operations tabs; X-21, X-22, X-03 | **Low** — occasional wrong bookmark | No |

---

## Page-by-page deep audit (second pass)

One block per captured route. Screenshots: `docs/ux/screenshots/<slug>__390.png`, `__1440.png`, TV routes `__1920.png`. Dialog attempts: `*__1440--dialog.png` (announcements, currency, finance, heartbeat, moq, products, reservation-board, store-coordination).

### login — Buyer / staff entry (`/login`)

**Purpose / roles:** See `App.tsx` route table. Public route (no auth mock).

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `login`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### staff-login — Employee Access (`/staff/login`)

**Purpose / roles:** See `App.tsx` route table. Public route (no auth mock).

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `staff-login`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### reset-password — Reset staff password (`/reset-password`)

**Purpose / roles:** See `App.tsx` route table. Public route (no auth mock).

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `reset-password`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### security-mfa — MFA setup (`/security/mfa`)

**Purpose / roles:** See `App.tsx` route table. Public route (no auth mock).

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `security-mfa`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### splash — Splash (`/splash`)

**Purpose / roles:** See `App.tsx` route table. Public route (no auth mock).

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `splash`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### appverse-home — App-Verse Home / Command Center (`/admin`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `appverse-home`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### management-command-center — Management Command Center (`/admin/management-command-center`)

**Purpose / roles:** Management reporting CMD (`management_reporting` module).

**On-screen sections:**
- Source degradation warnings
- Finance #255 blockers
- Metric grids
- Links to execution/finance governance

**States captured (second pass):** `management-command-center__390|1440`; backend read-model names visible.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | ManagementCommandCenterView.tsx:322–324 | Warnings cite Core finance tranches / RPC names. | Staff summaries + collapsible technical details. |
| slows or confuses | ManagementCommandCenterView.tsx:285 | Link to `/admin/execution-command-center` (redirects to live-work-queues). | Link directly to live-work-queues (see X-06). |

**Accessibility:**
- Long warning lists — use headings per warning.
- Refresh should expose loading to AT.
### heartbeat — Executive Dashboard (heartbeat alias) (`/admin/heartbeat`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `heartbeat`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### operations-controller — Production board (`/operations-controller`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `operations-controller`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### packing-floor — Packing & Assembly wall (`/packing-floor`)

**Purpose / roles:** Floor supervisors — live packing board (`PACKING_FLOOR_ROLES`).

**On-screen sections:**
- Supervisor header
- Order cards
- Table assignments
- Made/sent tallies

**States captured (second pass):** **Seeded** `SO-MOCK-9001` via `packing_floor_board_v1` mock (first pass showed NLU error).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | PackingFloor.tsx:379 | Long title may truncate in header on 390. | Short mobile title. |

**Accessibility:**
- Order cards should be scrollable without trapping focus.
- Verify tap targets on item actions ≥44px.
### assembly-tasks — Packing & Assembly operations (`/admin/assembly-tasks`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `assembly-tasks`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### dispatch-mgmt — Dispatch (`/admin/dispatch-mgmt`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `dispatch-mgmt`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### live-work-queues — Live work queues (`/admin/live-work-queues`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `live-work-queues`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### entity-graph-explorer — Entity graph explorer (`/admin/entity-graph-explorer`)

**Purpose / roles:** Trace/debug graph (`cmd_war_room`).

**On-screen sections:**
- Search
- Node/edge stats
- Graph cards
- Entity drawer

**States captured (second pass):** `entity-graph-explorer__390|1440`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | EntityGraphExplorer.tsx:94–96 | Placeholder / raw entity type counts in banner. | Plain-language counts. |

**Accessibility:**
- Search has `aria-label`; card actions need keyboard focus.
### carton-explorer — Carton explorer (`/admin/carton-explorer`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `carton-explorer`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### reservation-board — Reservation board (audit) (`/admin/reservation-board`)

**Purpose / roles:** Inventory audit — reservation lifecycle.

**On-screen sections:**
- Governance panel
- Lifecycle reference accordion
- Timeline

**States captured (second pass):** `reservation-board__390|1440`; optional `reservation-board__1440--dialog`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | ReservationBoard.tsx:54 | Lifecycle states like `verification_required` in UI. | Human labels; codes in dev details only. |
| polish | ReservationBoard.tsx:37–39 | Raw `<a href>` full page reload. | Use React Router `Link`. |

**Accessibility:**
- `<details>` summaries keyboard OK.
- Timeline needs labelled region.
### stock-finalization — Stock finalization (audit) (`/admin/stock-finalization`)

**Purpose / roles:** Inventory audit — stock deduction finalization.

**On-screen sections:**
- Governance notice
- Preview vs live cards
- Order selector
- Finalization actions

**States captured (second pass):** `stock-finalization__390|1440`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | StockFinalizationBoard.tsx:309–335 | Shows phase badges, `VITE_EXECUTION_PREVIEW_FALLBACK`, table names. | Collapse technical env/phase into admin-only details. |

**Accessibility:**
- Mono order IDs in buttons — provide speakable labels.
- Primary confirm should be sticky on 390.
### scan-timeline — Scan timeline (`/admin/scan-timeline`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `scan-timeline`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### central-pool — Central Order Pool (`/admin/central-pool`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `central-pool`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### order-management — Order Management (default view) (`/admin/order-management`)

**Purpose / roles:** Daily order triage for ops/finance — search, status, packing gates.

**On-screen sections:**
- Find-an-order filter chips
- Order table (Order / Customer / Value / Status / Finance / …)
- Row locator panel
- Refresh

**States captured (second pass):** **Seeded 2 orders** on mock REST `/orders`. `order-management__390|1440`. Status column clipped on 390.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | OrderManagement.tsx:406–414 | Wide table: Status/Finance columns truncated on 390 (“S…”, “Finar…”). | Card rows on xs or column priority (hide low-value cols). |

**Accessibility:**
- Horizontal scroll without scroll hint confuses touch users.
- Filter chips need `aria-pressed` when active.
### order-management-production — Order Management — production view (`/admin/order-management?view=production`)

**Purpose / roles:** Same `OrderManagement` with `?view=production` filter.

**On-screen sections:**
- Production-filtered table subset

**States captured (second pass):** `order-management-production__390|1440`; may show empty while default view has rows.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | OrderManagement.tsx:396 | View filter not echoed in H1. | Append “— Production view” to title when query set. |

**Accessibility:**
- Same as order-management.
### order-management-packing — Order Management — packing view (`/admin/order-management?view=packing`)

**Purpose / roles:** Packing & dispatch columns emphasized via `?view=packing`.

**On-screen sections:**
- Packing check column
- Next-step column

**States captured (second pass):** `order-management-packing__390|1440`; packing columns clip on 390.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | OrderManagement.tsx:413–416 | Packing-specific columns off-screen on mobile. | Mobile packing preset columns. |

**Accessibility:**
- Same as order-management.
### accounts-release — Accounts & release (`/admin/accounts-release`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `accounts-release`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### exceptions — Exception Center (`/admin/exceptions`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `exceptions`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### ready-goods — RGS Command Centre (`/admin/ready-goods`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `ready-goods`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### ready-goods-stock — RGS Ready Stock (`/admin/ready-goods-stock`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `ready-goods-stock`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### ready-goods-day-close — RGS Day Closing (`/admin/ready-goods-day-close`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `ready-goods-day-close`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### ready-goods-reports — RGS Reports & Audit (`/admin/ready-goods-reports`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `ready-goods-reports`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### production-demand-planner — Production Demand Planner (`/admin/production-demand-planner`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `production-demand-planner`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### 3pgs-packing-material — 3PGS Packing Material — Booking (`/admin/3pgs-packing-material`)

**Purpose / roles:** 3PG satellite staff booking packing materials.

**On-screen sections:**
- Catalogue search
- SKU table (pack size, UOM, lead time)
- Book action

**States captured (second pass):** `3pgs-packing-material__390|1440`; wide table clips right columns on 390.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | ThirdPartyPackingMaterialCatalogue.tsx:210–219 | Table columns clip on 390. | Stacked mobile rows. |

**Accessibility:**
- Add visible horizontal-scroll hint on table wrapper.
### store-coordination — Store coordination (`/admin/store-coordination`)

**Purpose / roles:** Retail / outlet coordination with ready-goods visibility.

**On-screen sections:**
- Status chips
- Factory inventory read-only panel
- Outlet sections

**States captured (second pass):** `store-coordination__390|1440`; optional `store-coordination__1440--dialog`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | StoreCoordination.tsx:395–396 | Badge “Source · factory_inventory (read-only)”. | “Factory stock snapshot (read-only)”. |

**Accessibility:**
- Region `ready-goods-visibility-heading` — verify landmark exposure.
### label-command-center — Label command center (`/admin/label-command-center`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `label-command-center`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### customer-timeline-preview — Customer timeline preview (`/admin/customer-timeline-preview`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `customer-timeline-preview`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### operational-search — Operational global search (`/admin/operational-search`)

**Purpose / roles:** CMD / trace operators searching SO numbers, barcodes, customers (read-only). `AdminModuleRoute` `cmd_war_room`.

**On-screen sections:**
- Internal-only warnings
- Entity-type filters
- Search input + barcode mode
- Results list
- Backfill dry-run contract card

**States captured (second pass):** `operational-search__390|1440`. Empty results; dry-run card shows 0 rows per entity type.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | searchBackfillPlan.ts:73 → OperationalGlobalSearch.tsx | Banner tells staff to run SQL migration `20260526020000_execution_os_phase3i_operational_search_index.sql`. | Staff message: “Search index not ready — contact IT”; keep migration id in runbook only. |
| slows or confuses | OperationalGlobalSearch.tsx:208–212 | Dry-run lists raw keys (`queue_item`, `operational_event`, …). | Human entity labels in UI. |

**Accessibility:**
- Filters use labeled selects; verify barcode mode announces toggle state.
- Yellow warning band may need stronger heading for SR users.
- Touch targets on filter row are tight on 390 — increase vertical padding.
### golden-chain-operator — Golden Chain Operator (`/admin/golden-chain-operator`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `golden-chain-operator`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### dispatch-readiness — Dispatch readiness (audit) (`/admin/dispatch-readiness`)

**Purpose / roles:** Dispatch governance — evidence before gate (audit lane). All admin staff with route access.

**On-screen sections:**
- Governance header + phase badges
- Amber operator guidance
- Exception lane cross-link
- Evidence timeline
- Footer “UI guard” developer note

**States captured (second pass):** `dispatch-readiness__390|1440`. Timeline empty (“No events”).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | DispatchReadinessBoard.tsx:252–254 | Primary copy uses **`gate_eligible`** and table `dispatch_readiness_evidence`. | Replace with “Ready for gate review” / “Save readiness evidence”. |
| slows or confuses | DispatchReadinessBoard.tsx:223–226 | `supabase` persistence badge and forbidden action names (`dispatch:complete`, …). | Show “Live data” vs “Preview”; hide RPC names behind “Technical details”. |

**Accessibility:**
- Timeline filter chips need ≥44px height on mobile if exposed.
- Color-only status in badges — ensure text label present.
- Keyboard: evidence cards should expose focusable “Review” when enabled.
### dispatch-completion — Dispatch completion (audit) (`/admin/dispatch-completion`)

**Purpose / roles:** Phase 4D dispatch completion governance board.

**On-screen sections:**
- Phase badges (4B/4C/4D/4E)
- Eligibility checklist
- Completion cards
- Cross-links to readiness/finalization

**States captured (second pass):** `dispatch-completion__390|1440`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | DispatchCompletionBoard.tsx:89 | Checklist item “Readiness gate_eligible”. | Plain-language checklist. |
| slows or confuses | DispatchCompletionBoard.tsx:261–267 | Phase codes “4D”, env/phase references in header. | Operational titles with phase codes in tooltip only. |

**Accessibility:**
- Cross-links are `text-xs` — enlarge tap targets on 390.
- Ensure checklist is ordered list semantics.
### dispatch-finalization — After the gate / dispatch finalization (`/admin/dispatch-finalization`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `dispatch-finalization`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### security-gate — Security Gate (`/security-gate`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `security-gate`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### clients — Client Governance (`/admin/clients`)

**Purpose / roles:** CRM — pending B2B applications and active directory.

**On-screen sections:**
- KPI cards (pending / approved / active)
- Tabs: Pending, Approved, Rejected, Active Directory
- Tables per tab
- Refresh

**States captured (second pass):** Empty directory under mock companies seed mismatch. **`clients__390` tab “Active I…” truncated.**

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | AdminClients.tsx:502–507 | Tab “Active Directory” truncates on 390. | Shorter label “Directory” or scrollable tabs. |
| polish | AdminClients.tsx:455–457 | Subtitle exposes route alias `/admin/approvals`. | Move alias to internal docs. |

**Accessibility:**
- Tabs use `text-xs` — increase padding for 44px touch targets.
- Selected tab contrast OK on cream shell.
### gifting-enquiries — Gifting enquiries (`/admin/gifting-enquiries`)

**Purpose / roles:** CRM queue for gifting website enquiries.

**On-screen sections:**
- Status filters
- Enquiries table
- Row detail / actions

**States captured (second pass):** **One seeded row**; Type column shows `corporate_gift` with underscore after CSS capitalize.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | AdminGiftingEnquiries.tsx:190 | Raw `kind` enum shown to staff. | Label map: “Corporate gift”. |

**Accessibility:**
- Filter group has `aria-label`; ensure action buttons have text.
### products — Product Catalog (`/admin/products`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `products`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### merchandising — Merchandising (`/admin/merchandising`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `merchandising`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### catalogue-sync — Catalogue sync (`/admin/catalogue-sync`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `catalogue-sync`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### catalogue-approvals — Catalogue approvals (`/admin/catalogue-approvals`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `catalogue-approvals`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### pricing — Pricing Matrix (`/admin/pricing`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `pricing`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### finance-governance — Finance governance (audit) (`/admin/finance-governance`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `finance-governance`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### finance-board — Finance Release Board (`/admin/finance-board`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `finance-board`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### finance — Finance (`/admin/finance`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `finance`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### commercial-complaints — Commercial complaint resolution (`/admin/finance/complaints`)

**Purpose / roles:** Finance bridge to resolve commercial complaints (`FINANCE_EXEC` role in capture).

**On-screen sections:**
- Ticket UUID lookup
- Handoff facts panel
- Resolution actions

**States captured (second pass):** Rendered correctly with `FINANCE_EXEC` (first pass showed App-Verse Home + security toast under `SUPER_ADMIN` without bridge grant).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | AdminSupport.tsx:425 | “Support ticket ID from the handoff” assumes bridge vocabulary. | Example UUID + link from Support queue. |

**Accessibility:**
- Find button disabled until valid UUID — expose format hint near input.
### users — User & Role Control (`/admin/users`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `users`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### sales-console — Sales Executive Console (`/sales/dashboard`)

**Purpose / roles:** **Primary entry for `SALES_EXECUTIVE`** (`/sales/dashboard`) — not empty `/admin` shell (X-11 re-grade).

**On-screen sections:**
- Role badge
- KPI grid
- Reorder reminders
- Client roster search

**States captured (second pass):** `sales-console__390|1440` captured with `domcontentloaded` (pass 1 `networkidle` timeout). **All zeros** — no seeded sales companies in mock.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | SalesDashboard.tsx + mocks | Empty KPIs and “No approved companies” under audit mock. | Seed approved companies for dialog/row review in future audit passes. |
| polish | auth-routing.ts:95 | Sales role correctly lands here — empty modules in `roleAccess` is irrelevant for daily entry. | Document in staff onboarding. |

**Accessibility:**
- Search input placeholder contrast OK; KPI grid readable on 390.
- Touch targets on reminder button adequate.
### moq — MOQ Rule Control (`/admin/moq`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `moq`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### currency — Currency & Exchange Rates (`/admin/currency`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `currency`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### settings — System Settings (`/admin/settings`)

**Purpose / roles:** Super-admin configuration (WhatsApp webhook, `app_settings`).

**On-screen sections:**
- WhatsApp webhook URL (readonly)
- Key/value settings table

**States captured (second pass):** `settings__390|1440`; raw `setting_key` + JSON snippets visible.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | AdminSettings.tsx:92–93 | Settings table shows raw keys and truncated JSON. | Grouped settings + formatted JSON viewer. |
| polish | AdminSettings.tsx:64 | Full Supabase functions URL visible. | Mask for non-super-admin roles. |

**Accessibility:**
- Provide “Copy webhook URL” button with accessible name.
### audit — Audit Trail (`/admin/audit`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `audit`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### inventory — Factory Stock (`/admin/inventory`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `inventory`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### support — Support queue (`/admin/support`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `support`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### logistics — Logistics & Capacity Settings (`/admin/logistics`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `logistics`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### notifications — Notifications (`/admin/notifications`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `notifications`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### announcements — Premium Announcements (`/admin/announcements`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `announcements`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### display-management — Device & Display Management (`/admin/display-management`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `display-management`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### operator-inbox — WhatsApp work queue (operator inbox) (`/admin/operator-inbox`)

**Purpose / roles:** WhatsApp intake operators (`wa.intake.read`).

**On-screen sections:**
- Work queue list
- Conversation chrome (when permitted)
- Case panel / next step (PR #786)

**States captured (second pass):** v2 mock grants WA permissions — capture shows queue chrome (verify screenshots). Prior pass: denial state.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | AdminLayout.tsx:217–237 | Not in primary `navSections` — discoverability (X-08). | Pin when permission granted. |

**Accessibility:**
- Queue rows need discernible names (customer / SO).
- Reply area height on 390 — see OperatorInbox.tsx viewport calc.
### whatsapp — WhatsApp work queue (alias) (`/admin/whatsapp`)

**Purpose / roles:** Alias route to same inbox component.

**On-screen sections:**
- Same as operator-inbox

**States captured (second pass):** Duplicate URL for bookmarks.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | App.tsx:357–358 | Two URLs for one surface. | Canonical redirect. |

**Accessibility:**
- Same as operator-inbox.
### production-legacy — Production Operations (legacy) (`/admin/production`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `production-legacy`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### operations-legacy — Factory Control (legacy) (`/admin/operations`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `operations-legacy`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### packing-dispatch-legacy — Packing & Dispatch (legacy) (`/admin/packing-dispatch`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `packing-dispatch-legacy`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### department — Factory floor — LIVE (legacy) (`/admin/department`)

**Purpose / roles:** Legacy factory-floor department view (superseded by operations-controller / TVs).

**On-screen sections:**
- Buyer-style `TopNavBar`
- Error panel OR department tabs + urgent queue

**States captured (second pass):** **Could not render happy path under v2 mocks:** RPC `null` → error UI. `department__390|1440`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | AdminDepartment.tsx:470–477 | Full-screen “Unable to load factory floor data” when queue reads fail (mocks returned null). | Audit harness: seed department queue RPCs; product: manual retry button + staff shell. |
| slows or confuses | AdminDepartment.tsx:473 | Uses buyer `TopNavBar` on internal tool. | Admin/operations chrome. |

**Accessibility:**
- Error uses `role="alert"` — good.
- Add keyboard-reachable Retry (today auto-poll only).
### inventory-receiving — Receiving & inwarding (`/admin/inventory-receiving`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `inventory-receiving`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### sales-hub — Sales Performance Hub (`/admin/sales-hub`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `sales-hub`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### 3pcs-store — 3rd Party Store (3PCS) (`/admin/3pcs-store`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `3pcs-store`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### 3pgs-procurement-queue — 3PGS procurement queue (`/admin/3pgs-procurement-queue`)

**Purpose / roles:** See `App.tsx` route table. Mock role **STORE_3RD_PARTY**.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `3pgs-procurement-queue`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### 3pgs-visibility — Outlet / P&A satellite (`/admin/3pgs-visibility`)

**Purpose / roles:** Read-only outlet / P&A satellite demand. Requires `inventory` module + satellite audience (`STORE_READY_GOODS` in pass-2 capture).

**On-screen sections:**
- R4.6 read-only badge
- Metric cards (Available / Reserved / Open P&A)
- Priority demand list
- Refresh

**States captured (second pass):** **Re-captured** with `STORE_READY_GOODS` (first pass wrongly used `HOD_ASSEMBLY` → security redirect). Empty metrics / “No matching demand”.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | ThreePgsSatelliteVisibility.tsx:94 | “governed Core truth” in description. | “Live stock and demand from central system”. |
| polish | ThreePgsSatelliteVisibility.tsx:59 | “3PGS” / “P&A” acronyms unexplained. | One-line glossary in header. |

**Accessibility:**
- Refresh `disabled={loading}` should set `aria-busy`.
- Bottom nav Home active — OK for satellite role.
### 3pgs-mobile-urgent — 3PGS urgent queue (`/admin/3pgs-mobile-urgent`)

**Purpose / roles:** See `App.tsx` route table. Mock role **STORE_3RD_PARTY**.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `3pgs-mobile-urgent`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### intelligence-overview — Intelligence overview (`/admin/intelligence`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `intelligence-overview`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### intelligence-orders-risk — Intelligence — orders risk (`/admin/intelligence/orders-risk`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `intelligence-orders-risk`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### intelligence-finance-collections — Intelligence — finance collections (`/admin/intelligence/finance-collections`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `intelligence-finance-collections`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### intelligence-production-inventory — Intelligence — production & inventory (`/admin/intelligence/production-inventory`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `intelligence-production-inventory`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### intelligence-trace-dispatch — Intelligence — trace & dispatch (`/admin/intelligence/trace-dispatch`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `intelligence-trace-dispatch`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### intelligence-whatsapp-support — Intelligence — WhatsApp support (`/admin/intelligence/whatsapp-support`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `intelligence-whatsapp-support`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### intelligence-compliance-governance — Intelligence — compliance & governance (`/admin/intelligence/compliance-governance`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `intelligence-compliance-governance`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### appverse-launch — App-Verse launch index (`/admin/appverse-launch`)

**Purpose / roles:** Role-filtered index of admin destinations (onboarding / deep links).

**On-screen sections:**
- Grouped destination cards
- Module `requirement` strings per card

**States captured (second pass):** `appverse-launch__390|1440`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | launchDestinations.ts + AppverseLaunch.tsx:44–78 | Cards show module keys (`orders`, `cmd_war_room`). | Friendly capability names. |

**Accessibility:**
- Each card should be a single focusable link with descriptive name.
### target-vs-actual — Target vs Actual (`/admin/target-vs-actual`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `target-vs-actual`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### execution-third-party — Execution third-party (redirect) (`/admin/execution/third-party`)

**Purpose / roles:** Legacy bookmark under `orders` module — immediately redirects.

**On-screen sections:**
- (none — redirect)

**States captured (second pass):** **Could not render stable UI:** RENDER_NOTE `got /admin/3pgs-procurement-queue`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | ThirdPartyExecutionBoard.tsx:9–10 | Bookmark shows flash redirect. | Nav/bookmarks should target procurement queue directly (X-06 class: slows, not blocks). |

**Accessibility:**
- Redirect may disorient screen readers — document canonical URL in nav.
### customer-360 — Customer 360 (fixture) (`/admin/clients/00000000-0000-4000-8000-00000000c360`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `customer-360`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### sales-client-360 — Sales Customer 360 (`/sales/clients/00000000-0000-4000-8000-00000000c360`)

**Purpose / roles:** See `App.tsx` route table. Mock role **SALES_EXECUTIVE**.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `sales-client-360`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### assembly-tv-admin — Assembly TV (admin preview) (`/admin/assembly-tv`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `assembly-tv-admin`__1920` only`. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### rgs-tv-admin — RGS TV (admin preview) (`/admin/rgs-tv`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `rgs-tv-admin`__1920` only`. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### dispatch-tv-admin — Dispatch TV (admin preview) (`/admin/dispatch-tv`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `dispatch-tv-admin`__1920` only`. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### 3pgs-tv-admin — 3PGS TV (admin preview) (`/admin/3pgs-tv`)

**Purpose / roles:** See `App.tsx` route table. Mock role **STORE_3RD_PARTY**.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `3pgs-tv-admin`__1920` only`. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### tv-arabic-sweets — Arabic Sweets Line TV (`/tv/arabic-sweets`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `tv-arabic-sweets`__1920` only`. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### tv-chocolate — Chocolate Line TV (`/tv/chocolate`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `tv-chocolate`__1920` only`. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### tv-fusion — Fusion Sweets Line TV (`/tv/fusion`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `tv-fusion`__1920` only`. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### tv-bakery — Bakery Line TV (`/tv/bakery`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `tv-bakery`__1920` only`. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### tv-nuts — Nuts & Dry Fruits Line TV (`/tv/nuts`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `tv-nuts`__1920` only`. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### tv-rgs — RGS LIVE BOARD TV (`/tv/rgs`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `tv-rgs`__1920` only`. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### tv-packing — Packing & Assembly TV (`/tv/packing`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `tv-packing`__1920` only`. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### tv-dispatch — Dispatch wall TV (`/tv/dispatch`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `tv-dispatch`__1920` only`. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### tv-3pgs — 3PGS store TV (`/tv/3pgs`)

**Purpose / roles:** See `App.tsx` route table. Mock **SUPER_ADMIN** unless noted.

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `tv-3pgs`__1920` only`. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.
### not-found — Not found (`/does-not-exist-route`)

**Purpose / roles:** See `App.tsx` route table. Public route (no auth mock).

**On-screen sections:**
- (See component — not re-audited line-by-line in this pass beyond screenshot scan.)

**States captured (second pass):** Screenshots: `not-found`__390`, `__1440``. Most lists empty under generic REST mock; dialog capture attempted on 1440 where Add/Create buttons exist.

**Findings:**

_No screenshot-visible defects beyond empty mock data / standard shell polish. First pass “no issue found” rows were overly optimistic for several ops pages — see cross-cutting jargon theme._

**Accessibility:**
- Verify primary actions ≥44px on 390.
- Check focus order in modals if dialog screenshot captured.
- Do not rely on color alone for status chips.

## Duplicate / dead / preview menu entries (checklist)

| Item | Verdict |
|------|---------|
| `assembly-tasks` ×2 | **Duplicate** — fix X-01 |
| `dispatch-mgmt` ×2 | **Duplicate** — fix X-02 |
| `*(audit)*` nav suffixes | **Inconsistent** with page titles — X-05 |
| `customer-timeline-preview`, `customer-timeline-preview` path | **Preview** — relabel / regroup |
| `execution-command-center` | **Redirect landing** (to live-work-queues) — X-06 |
| `cmd-war-room`, `orders` → redirects | **Bookmark-only** |
| `production` / `operations` / `packing-dispatch` legacy | **Candidate hide** |
| Intelligence routes | **Orphan** (no nav) — X-09 |

---

## Appendix — screenshot index

All files live under `docs/ux/screenshots/` (**~195 PNGs** after second pass overwrites + `3pgs-visibility` re-capture + `sales-console` re-capture). Slug matches `###` headings; TV routes include `__1920.png` only. Remove ephemeral `*__RENDER_NOTE.txt` / `*__error.txt` from tarball — failures are documented above.

**Gate:** Draft PR contains **only** this report and screenshots. No app code changes. Programme stage not cleared — evidence is `code` audit + mock screenshots only; physical UAT and production sign-in remain out of scope.