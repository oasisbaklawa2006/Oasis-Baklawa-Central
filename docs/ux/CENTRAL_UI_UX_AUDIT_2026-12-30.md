# Central Admin Web — UI/UX audit (30 Dec 2026)

**Repository:** `oasisbaklawa2006/Oasis-Baklawa-Central`  
**Baseline:** `main` @ `6c49502` (screenshots rebuilt on PR branch second pass)  
**Scope:** Report only. No application code, migrations, or production data access.  
**Standard:** Reduce staff thinking effort — every screen should answer: what is this for, what needs me now, what do I tap, did it work?  
**Passes:** **v1** inventory; **v2** screenshots (all routes); **v3** daily-work deep dive; **v4** source-driven blocks for **all** routes (inventory, tap counts, save/destructive behaviour). Other routes retain v2 screenshot notes unless marked pass-3 deep.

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
| **4** | Dispatch governance plain language | X-23; `DispatchReadinessBoard` / `DispatchCompletionBoard` / `StockFinalizationBoard`; golden-chain phase labels | **Medium** — dispatch audit lane read daily by incharge | No |
| **5** | 3PGS satellite + procurement paths | 3pgs-visibility glossary; 3pgs-packing-material mobile; execution-third-party canonical URL | **Medium** — store/satellite staff | No |
| **6** | Clients / CRM mobile | X-24 clients tabs; gifting kind labels; commercial-complaints handoff; Customer 360 UUID subtitle | **Medium** — sales/CRM approvers | No |
| **7** | Ops search & CMD surfaces | operational-search migration banner; MCC warnings; entity-graph banner; reservation-board enums; store-coordination badges; settings raw keys; appverse-launch module keys | **Medium** — CMD / governance readers | No |
| **8** | Workspace landing & module alignment | X-06 MCC/workspace links; X-10 dispatch `moduleKey`; X-09 intelligence nav | **Low–medium** — wrong first click, not blocked | No |
| **9** | Executive naming / home IA | X-14, X-15, X-19, X-07, X-16, X-17 | **Low** — credibility & scan time | No |
| **10** | Legacy hide + SPA polish | department deprecation/error UX; legacy production/operations tabs; X-21, X-22, X-03 | **Low** — occasional wrong bookmark | No |
| **11** | Admin safety guards | `AdminUsers` inline role change confirm; dispatch carton lock confirm; client reject second confirm | **Medium** — prevents mistaken RBAC/dispatch/CRM actions | No |

---

## Page-by-page deep audit (second pass)

One block per captured route. **All routes (v4)** include source-derived UI inventory from source, tap-count notes, and save/destructive behaviour. Screenshots: `docs/ux/screenshots/<slug>__390.png`, `__1440.png`, TV routes `__1920.png`. Dialog/sheet captures: `*__1440--dialog.png`, `clients__1440--sheet.png`.
### login — Buyer / staff entry (`/login`)

**Purpose / roles:** `AuthEntry` — Public route.

**UI inventory (source):**
- Source: `src/pages/AuthEntry.tsx`
- Primary heading: “Language and currency”.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `login__390`, `login__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | AuthEntry.tsx:152–159 | Staff entry only in footer “Admin Access”. | Persistent employee CTA on step 1. |

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### staff-login — Employee Access (`/staff/login`)

**Purpose / roles:** `StaffLogin` — Public route.

**UI inventory (source):**
- Source: `src/pages/StaffLogin.tsx`
- Primary heading: “Employee Access”.
- Save/load errors: 5 `toast.error` site(s) (e.g. src/pages/StaffLogin.tsx:91, src/pages/StaffLogin.tsx:99, src/pages/StaffLogin.tsx:117).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `staff-login__390`, `staff-login__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### reset-password — Reset staff password (`/reset-password`)

**Purpose / roles:** `ResetPassword` — Public route.

**UI inventory (source):**
- Source: `src/pages/ResetPassword.tsx`
- Save/load errors: 10 `toast.error` site(s) (e.g. src/pages/ResetPassword.tsx:29, src/pages/ResetPassword.tsx:49, src/pages/ResetPassword.tsx:54).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `reset-password__390`, `reset-password__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### security-mfa — MFA setup (`/security/mfa`)

**Purpose / roles:** `SecurityMfa` — Public route.

**UI inventory (source):**
- Source: `src/pages/SecurityMfa.tsx`
- Primary heading: “Authenticator security”.
- Prominent buttons (sample): void load()}>, void startEnrolment()} disabled=, void discardAndRestart()} disabled=, setShowKey((v) => !v)}>, void copyKey(view.pending!.secret)}>, void load()}>Refresh.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `security-mfa__390`, `security-mfa__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### splash — Splash (`/splash`)

**Purpose / roles:** `Splash` — Public route.

**UI inventory (source):**
- Source: `src/pages/Splash.tsx`

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `splash__390`, `splash__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### appverse-home — App-Verse Home / Command Center (`/admin`)

**Purpose / roles:** `AdminDashboard` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminDashboard.tsx`
- Tabs/triggers: ): number, , ))}.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `appverse-home__390`, `appverse-home__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | AppverseAdminHome.tsx:66–125 | Duplicate destinations in details (X-19). | Single path per destination. |

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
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
- Refresh should expose loading to AT.### heartbeat — Executive Dashboard (`/admin/heartbeat`)

**Purpose / roles:** `AdminDashboard` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminDashboard.tsx`
- Tabs/triggers: ): number, , ))}.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `heartbeat__390`, `heartbeat__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | AdminDashboard.tsx:401 | Misleading super-admin subtitle (X-15). | Role-aware subtitle. |

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### operations-controller — Production board (`/operations-controller`)

**Purpose / roles:** Floor HOD handheld (`OPERATIONS_CONTROLLER_ROLES`, `OperationsController.tsx`, `App.tsx:268`).

**UI inventory:** Department/job queue UI (outside AdminLayout)—job cards, scan actions, filters; polling refresh (see component for station header).

**Main daily task:** Open board → select department/job → record progress—**2–3 taps** to active job (floor-speed workflow).

**Save failure:** Error states in component tests reference polling—staff see retry via refresh/poll (read `OperationsController.tsx` error panels in UAT).

**Destructive:** None identified in skim—status moves are forward-only.

**States captured:** Seeded `production_jobs`; `operations-controller__390|1440`.

**Checked:** Role gate, mobile layout without admin nav.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | — | **No code-level UX defects filed** after reviewing structure; empty mock limits dialog review. | Seed jobs with mixed priorities for next audit pass. |

**Accessibility:** Floor contrast on production chrome—verify in physical UAT.

### packing-floor — Packing & Assembly wall (`/packing-floor`)

**Purpose / roles:** `PACKING_FLOOR_ROLES` (`PackingFloor.tsx`, `App.tsx:269`).

**UI inventory:** Supervisor header, order cards, table assignments, made/sent counts, item-level actions (accept/close/etc.—see `PackingFloor.tsx` action handlers ~`344` toasts).

**Main daily task:** Open floor → tap order card → increment made/sent ≈ **2–3 taps** per line.

**Save failure:** `toast.error(result.message)` (`:344`).

**Destructive:** Close order actions—verify confirm in component (grep if needed); pass 3 read: toasts only on failure.

**States captured:** `packing_floor_board_v1` mock with SO-MOCK-9001; `packing-floor__390|1440`.

**Checked:** Seeded row visibility, priority badge, long title truncation (`:379`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | `PackingFloor.tsx:379` | Long page title truncates on narrow header. | Short mobile title. |

**Checked close-order flows:** scan `PackingFloor.tsx` for confirm dialogs—none found; floor actions are immediate with toast feedback only.

**Accessibility:** Touch-first; ensure item action buttons ≥44px.

### assembly-tasks — Packing & Assembly operations (`/admin/assembly-tasks`)

**Purpose / roles:** `AssemblyManagement` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AssemblyManagement.tsx`
- Primary heading: “Packing & Assembly operations”.
- Prominent buttons (sample): void load()} disabled=, void handleLookupOrder()}>Look up order, void handleCreateJob()}>Create job (decompose BOM to Level 0), setFilter(value)} className="capitalize">, void handleRaise3pgsRequirement(component.id, shortfallQty)}>Raise 3PGS requirement, void handleConsumption(component.id)}>Log.
- Save/load errors: 21 `toast.error` site(s) (e.g. src/pages/admin/AssemblyManagement.tsx:249, src/pages/admin/AssemblyManagement.tsx:296, src/pages/admin/AssemblyManagement.tsx:325).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `assembly-tasks__390`, `assembly-tasks__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### dispatch-mgmt — Dispatch (`/admin/dispatch-mgmt`)

**Purpose / roles:** `AdminModuleRoute` `dispatch` (`DispatchManagement.tsx`, `App.tsx:553+`).

**UI inventory (high level):** Shipment/consignment list, carton workspace, **Open carton**, barcode scan fields, weight/photo evidence, lock carton, ready to load, packing list generate/submit/correct (`:355–796` toasts).

**Main daily task:** Select shipment → open carton → scan items → photo → lock ≈ **6+ taps** + **mandatory typing** (barcode, batch, weights, photo).

**Save failure:** Detailed `toast.error` per step (“Barcode and batch/lot are required”, etc.).

**Destructive:** Lock carton / submit packing list—irreversible governance steps; **no** `window.confirm`—staff rely on toast success.

**States captured:** Limited mock (consignments); `dispatch-mgmt__1440` shell.

**Checked:** Validation messages, photo size/type (`:583–587`), correction reason required (`:742`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `DispatchManagement.tsx:511–515` | Scan form requires manual barcode + batch every time—scanner wedge helps but batch may duplicate system data. | Prefill batch when single lot on order line. |
| slows or confuses | `DispatchManagement.tsx:652–674` | Lock carton irreversible with toast only—mis-tap risk. | Confirm dialog before lock. |

**Accessibility:** Dense ops UI—keyboard focus order on scan input critical; auto-focus pattern like security gate.

### live-work-queues — Live work queues (`/admin/live-work-queues`)

**Purpose / roles:** `LiveWorkQueues` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/LiveWorkQueues.tsx`
- Primary heading: “Live work queues”.
- Prominent buttons (sample): setCustomerRiskOnly((v) => !v)}
          >
            Customer risk, setBlockedOnly((v) => !v)}
          >
            Blocked only.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `live-work-queues__390`, `live-work-queues__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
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
- Search has `aria-label`; card actions need keyboard focus.### carton-explorer — Carton explorer (`/admin/carton-explorer`)

**Purpose / roles:** `CartonExplorer` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/CartonExplorer.tsx`
- Primary heading: “Carton explorer”.
- Prominent buttons (sample): void refresh()} disabled=.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `carton-explorer__390`, `carton-explorer__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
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
- Timeline needs labelled region.### stock-finalization — Stock finalization (audit) (`/admin/stock-finalization`)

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
- Primary confirm should be sticky on 390.### scan-timeline — Scan timeline (`/admin/scan-timeline`)

**Purpose / roles:** `ScanTimeline` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/ScanTimeline.tsx`
- Primary heading: “Scan timeline”.
- Prominent buttons (sample): void refresh()} disabled=.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `scan-timeline__390`, `scan-timeline__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### central-pool — Central Order Pool (`/admin/central-pool`)

**Purpose / roles:** Order command snapshot for staff with `orders` module (`AdminModuleRoute` @ `App.tsx:374–378`). Component: `CentralOrderPoolCommandCentre.tsx`.

**UI inventory (source):**
| Section | Controls | Status / copy |
|--------|----------|----------------|
| Header | H1 “Central Order Pool”, subtitle, **Refresh** button (`:89–92`) | Loading disables refresh |
| Error card | Shown when snapshot loader returns `result.error` (`:95–101`) | Destructive border; message from loader |
| Metric tiles | New from WhatsApp, To confirm or pay, In production, Packing and dispatch (`:104–108`) | Counts from `centralOrderPoolMetrics` |
| Queues grid | Per-lens cards + **Open** → `Link` to lens routes (`:111–139`) | Badge count per lens |
| Recent orders table | Order, Customer, Priority, Owner, Days left, Status, **Open** → order-mgmt deep link (`:142–203`) | Empty: “No orders yet”; loading spinner |

**Main daily task (triage one order):** From App-Verse Home → Operations workspace → Central Order Pool ≈ **2–3 taps** to land; **1 tap** “Open” on a queue lens or **Open** on a recent row → Order Management with `orderId` (**+1 tap**). No inline confirm on pool—navigation only.

**Save failure:** Refresh re-runs `loadCentralOrderPoolSnapshot()`; errors surface in red card (`:95–101`) without retry button (staff must tap Refresh again).

**Destructive actions:** None on this surface.

**States captured (pass 3):** Seeded `orders` (recent table) + `suggested_orders` HEAD counts where mocked; `central-pool__390|1440`.

**What we checked:** Lens visibility by role (`visibleCentralOrderPoolLenses`), empty vs loading vs error card, deep link query shape, mobile table scroll.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `centralOrderPoolSnapshotLoader.ts:73–131` | Under weak mocks, `error` string can appear with **no partial metrics**—staff see only failure. | Show last-good snapshot + “stale” banner; keep metrics if counts succeed. |
| polish | `CentralOrderPoolCommandCentre.tsx:187` | Priority column shows raw band enum uppercase. | Humanize band labels. |
| polish | `CentralOrderPoolCommandCentre.tsx:95–101` | Load failure has no dedicated **Retry** (only header Refresh). | Duplicate Refresh as “Try again” in error card. |

**Accessibility:** H2 “Queues” is labelled (`aria-labelledby`); table scroll on 390 needs visible hint; Refresh icon should keep `aria-busy` when `loading`.

### order-management — Order Management (`/admin/order-management`)

**Purpose / roles:** Global order pipeline for ops/finance/sales roles (`OrderManagement.tsx`, `App.tsx:372`). Production/packing views are the same component with `?view=` (`OrderManagement.tsx:97–100, 133, 393–396`).

**UI inventory:**
| Section | Controls | Confirmations |
|--------|----------|---------------|
| Header | H1, order count, **Refresh** (`:391–401`) | — |
| `OrderLocatorPanel` | Search chips (SO, client, status, dept, SKU, dispatch, exceptions), opens **Trace** sheet (`:404`) | — |
| Table columns | Order (+ stagnancy badge), Customer, Value, **Status** pill, **FinanceReleaseChips**, Packing check, **Next step** button or handoff **Link**, **View** (picking sheet), **Trace** (`:406–523`) | Status actions call governed RPCs—**no modal**; failures → `toast.error` (`:249–370`) |
| Picking sheet | `Sheet` “Picking List”, line items, **Print** if present (`:531+`) | Close via sheet dismiss |
| Trace sheet | `OrderTraceSheet` | — |

**Governed actions (next-step buttons):** `handleAction` (`:218–371`) — confirm prepaid (`confirmPrepaidOrderAwaitingAdvance`), production release, packed ready, dispatch clear; each failure uses `coreErrorText` toast; **no** `window.confirm` before transition.

**Main daily task (advance one order one step):** Home → Order Management **2 taps**; locate row (scroll/filter) **0–2**; tap **Next step** (**1**) → **~3–5 taps** if action available on this screen; otherwise handoff link adds navigation.

**Redundant typing:** Locator may re-type SO when order id already known from Central Pool deep link (`?orderId=`—verify scroll/highlight in live UAT; component reads param indirectly via locator).

**Save failure:** `toast.error` messages per transition (“Order confirmation denied”, “Production release denied”, etc.); list refetches via realtime/polling.

**Destructive:** Cancelled status is terminal display only—no cancel button on this page.

**States captured:** 2+ seeded `orders`; picking sheet + trace; `order-management__390|1440`.

**Checked:** `roleCanAct` hides buttons for wrong role (`:71–75`), `HANDLED_ELSEWHERE` links (`:52–65`), packing gate blocked tooltip (`:469–484`), 390px column truncation.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `OrderManagement.tsx:406–414` | On 390px, **Status / Finance / Packing** columns clip—staff cannot read state without horizontal scroll. | Card layout or column priority on xs. |
| slows or confuses | `OrderManagement.tsx:488–509` | “Next step” often replaced by text link to another module—extra navigation, easy to miss packing gate blockers (title-only tooltip). | Inline blocker summary on mobile. |
| polish | `OrderManagement.tsx:290–318` | Credit fast-track shows stacked `toast.info` + success—two toasts. | Single consolidated toast. |

**Accessibility:** Handoff links are small `text-xs`; primary action buttons should stay ≥44px height; packing blocked relies on `title` tooltip (poor for keyboard/SR).

### order-management-production — (see `order-management`)

Same component as **order-management** with `?view=production` or `?view=packing` (`OrderManagement.tsx:97–100`). Third-pass inventory, tap counts, and findings are documented under **order-management**; screenshots remain `order-management-production__390|1440`.

### order-management-packing — (see `order-management`)

Same component as **order-management** with `?view=production` or `?view=packing` (`OrderManagement.tsx:97–100`). Third-pass inventory, tap counts, and findings are documented under **order-management**; screenshots remain `order-management-packing__390|1440`.

### accounts-release — Accounts & release (`/admin/accounts-release`)

**Purpose / roles:** Finance exit wizard for packed orders (`AdminAccountsRelease.tsx`, governed finance APIs).

**UI inventory:**
| Section | Controls |
|--------|----------|
| Order picker | List of `EXIT_STATUSES` orders (`:67`), select order |
| Step cards | Packing list → Balance (PI request/payment) → Invoice → E-way → Clearance (`:75–81, StepCard`) |
| Forms | `BalancePaymentForm`, document uploads, payment action radios (`:89–93`), governed submit buttons |
| Deep link | `?orderId=` focus (`:118`) |

**Main daily task:** Select order → complete balance step → invoice → clearance ≈ **many taps** (multi-step); each step gated by `financeExitStage` (`:111–113`).

**Save failure:** `toast.error(coreErrorText(...))` (`:151, 227`); known() throws for missing ids (`:84–86`).

**Destructive:** Clearance/release moves order to dispatch—governed RPC, no extra UI confirm beyond step commit buttons (verify each step button label in live UAT).

**States captured:** Seeded order in `packed_ready` / `awaiting_final_payment`; `accounts-release__1440`.

**Checked:** Step gating messages, payment option copy, focus order param.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminAccountsRelease.tsx:75–81` | Five-step jargon labels—staff must learn sequence. | Progress stepper with “you are here” and blocked reason. |

**Accessibility:** Step cards are numbered visually only—add `aria-current` on active step.

### exceptions — Exception Center (`/admin/exceptions`)

**Purpose / roles:** `AdminExceptions` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminExceptions.tsx`

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `exceptions__390`, `exceptions__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### ready-goods — RGS Command Centre (`/admin/ready-goods`)

**Purpose / roles:** `ReadyGoodsStore` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/ReadyGoodsStore.tsx`
- Primary heading: “RGS Command Centre”.
- Prominent buttons (sample): void handleRecordReceipt(transfer)}>, void handleAcceptReceipt(transfer)}>, void handlePickReservation(reservation)}>, void handleIssueStock(reservation)}>, void handleReleaseReservation(reservation)}>, void handleAcknowledgeIssue(issue)}>.
- Inline alert region near line 842.
- Inline alert region near line 863.
- Save/load errors: 22 `toast.error` site(s) (e.g. src/pages/admin/ReadyGoodsStore.tsx:346, src/pages/admin/ReadyGoodsStore.tsx:348, src/pages/admin/ReadyGoodsStore.tsx:352).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `ready-goods__390`, `ready-goods__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### ready-goods-stock — RGS Ready Stock (`/admin/ready-goods-stock`)

**Purpose / roles:** `RgsStockPosition` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/RgsStockPosition.tsx`
- Primary heading: “RGS Ready Stock”.
- Prominent buttons (sample): void load()} disabled=.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `ready-goods-stock__390`, `ready-goods-stock__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### ready-goods-day-close — RGS Day Closing (`/admin/ready-goods-day-close`)

**Purpose / roles:** `RgsDayClose` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/RgsDayClose.tsx`
- Primary heading: “RGS Day Closing”.
- Prominent buttons (sample): void load()} disabled=.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `ready-goods-day-close__390`, `ready-goods-day-close__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### ready-goods-reports — RGS Reports & Audit (`/admin/ready-goods-reports`)

**Purpose / roles:** `RgsReports` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/RgsReports.tsx`
- Primary heading: “RGS Reports &amp; Audit”.
- Prominent buttons (sample): void load()} disabled=.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `ready-goods-reports__390`, `ready-goods-reports__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### production-demand-planner — Production Demand Planner (`/admin/production-demand-planner`)

**Purpose / roles:** `RgsProductionDemandPlanner` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/RgsProductionDemandPlanner.tsx`
- Primary heading: “Production Demand Planner”.
- Prominent buttons (sample): void load()} disabled=, void handleRaiseDemand()}>, void handleRouteAll(row)}>.
- Save/load errors: 6 `toast.error` site(s) (e.g. src/pages/admin/RgsProductionDemandPlanner.tsx:255, src/pages/admin/RgsProductionDemandPlanner.tsx:257, src/pages/admin/RgsProductionDemandPlanner.tsx:282).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `production-demand-planner__390`, `production-demand-planner__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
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
- Add visible horizontal-scroll hint on table wrapper.### store-coordination — Store coordination (`/admin/store-coordination`)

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
- Region `ready-goods-visibility-heading` — verify landmark exposure.### label-command-center — Label command center (`/admin/label-command-center`)

**Purpose / roles:** `LabelCommandCenter` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/LabelCommandCenter.tsx`
- Primary heading: “Label command center”.
- Prominent buttons (sample): navigator.clipboard.writeText(jsonPreview).catch(() =>.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `label-command-center__390`, `label-command-center__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### customer-timeline-preview — Customer timeline preview (`/admin/customer-timeline-preview`)

**Purpose / roles:** `CustomerTimelinePreview` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/CustomerTimelinePreview.tsx`
- Primary heading: “Customer timeline preview”.
- Prominent buttons (sample): void loadByOrderId(orderId, soRef || undefined)}
          >.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `customer-timeline-preview__390`, `customer-timeline-preview__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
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
- Touch targets on filter row are tight on 390 — increase vertical padding.### golden-chain-operator — Golden Chain Operator (`/admin/golden-chain-operator`)

**Purpose / roles:** `GoldenChainOperatorWizard` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/GoldenChainOperatorWizard.tsx`
- Primary heading: “Golden Chain Operator”.
- Prominent buttons (sample): void reloadList()}
              disabled=, void runPrimaryAction()}
            >.
- Save/load errors: 4 `toast.error` site(s) (e.g. src/pages/admin/GoldenChainOperatorWizard.tsx:112, src/pages/admin/GoldenChainOperatorWizard.tsx:125, src/pages/admin/GoldenChainOperatorWizard.tsx:520).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `golden-chain-operator__390`, `golden-chain-operator__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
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
- Keyboard: evidence cards should expose focusable “Review” when enabled.### dispatch-completion — Dispatch completion (audit) (`/admin/dispatch-completion`)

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
- Ensure checklist is ordered list semantics.### dispatch-finalization — After the gate / dispatch finalization (`/admin/dispatch-finalization`)

**Purpose / roles:** `DispatchFinalizationBoard` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/DispatchFinalizationBoard.tsx`
- Primary heading: “After the gate”.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `dispatch-finalization__390`, `dispatch-finalization__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### security-gate — Security Gate (`/security-gate`)

**Purpose / roles:** Gate staff scan-out (`AdminB2bSecurityGate.tsx`, `App.tsx:272`).

**UI inventory:**
| Section | Fields / actions |
|--------|------------------|
| Scan form | Barcode text input (auto-refocus `:75–83`), submit scan |
| Feedback | `idle/success/error/duplicate` banner (`:58–59`) |
| History | Last 12 scans (`:85–86`) |
| Departure panel (dispatch roles) | Transporter, mode, LR/AWB, vehicle, driver, photo, dispatched-at, **Save departure** (`:52, 178, 206`) |
| Customer comm | Optional governed WhatsApp dispatch message (`:242`) |

**Main daily task:** Focus scan field → scan carton → read result ≈ **1 tap** + scan (typing if manual).

**Save failure:** `toast.error(coreErrorText(...))` (`:159, 208, 248`); invalid carton sets error state (`:111–114`).

**Destructive:** Departure save—photo required (`:178`); no second confirm modal.

**States captured:** Mock carton/consignment if seeded; `security-gate__390|1440`.

**Checked:** Ambiguous barcode handling (`:101–109`), auto-focus interval, role-gated departure form.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | `AdminB2bSecurityGate.tsx:75–83` | Aggressive refocus every 1s may steal focus from departure fields. | Refocus only when on scan step. |
| polish | `AdminB2bSecurityGate.tsx:141–143` | Subtitle shows internal identifiers in success path (order labels)—acceptable; duplicate scan state clear. | — |

**Accessibility:** Large scan feedback text—good contrast; departure fields need labels associated (`PROOF_FIELD` classes).

### clients — Client Governance (`/admin/clients`)

**Purpose / roles:** B2B application review + active directory (`AdminClients.tsx`, `App.tsx:310`).

**UI inventory:**
| Section | Fields / buttons | Confirmation |
|--------|------------------|--------------|
| KPI cards | Pending / Approved / Active directory counts (`:461–490`) | — |
| Tabs | Pending, Approved, Rejected, **Active Directory** (`:500–508`) | — |
| Pipeline (pending etc.) | Table/cards → select app → sheet with: Pricing slab* , Account manager, Admin notes, Rejection reason*, **Approve & Activate**, **Reject**, Request more info + note (`:763–879`) | Reject requires reason (`:316` toast if empty); approve requires slab (`:244`) |
| Directory tab | Search, cards: credit, discount, **Customer 360**, edit icon (`:529–600`) | Edit opens **Dialog** credit limit etc. (`:901–959`) |

**Main daily task (approve one applicant):** Clients tab → Pending → select row → choose **Pricing slab** → **Approve & Activate** ≈ **4–5 taps** + slab selection (required typing avoided if slabs loaded).

**Save failure:** Toasts: “Failed to approve client.” (`:306`), “Failed to reject” (`:340`), tab error with **Retry** (`:521–527`).

**Destructive:** Reject is irreversible copy (`:834`) but **no second confirm modal**—single click after reason entered. Approve disabled without slab (`:839`).

**States captured:** Seeded `b2b_applications` pending row + `pricing_slabs` + directory company; sheet/dialog screenshots.

**Checked:** Mobile sheet path (`:614+`), slab validation, portal invite toast (`:393`), route alias subtitle (`:455–457`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminClients.tsx:502–507` | “Active Directory” tab truncates on 390px. | Shorter label or scrollable tab list. |
| slows or confuses | `AdminClients.tsx:455–457` | Subtitle exposes `/admin/approvals` route alias. | Remove from staff-facing copy. |
| polish | `AdminClients.tsx:851–860` | Reject is one tap after typing reason—no “Are you sure?” | Optional confirm for reject. |

**Accessibility:** Approve/Reject buttons `min-h-12` (`:841, 856`); tab triggers `text-xs` may be small for touch.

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
- Filter group has `aria-label`; ensure action buttons have text.### products — Product Catalog (`/admin/products`)

**Purpose / roles:** Catalogue authority (`AdminProducts.tsx`, `App.tsx:312`).

**UI inventory (edit sheet/modal—primary maintenance UI):**
| Area | Fields / actions |
|------|------------------|
| List | Search/filter, product cards, **Add product**, edit icon, status toggle |
| Form | Name*, wholesale price*, production department*, HSN/GST when active, BOM components, images, AI description buttons (`:482–503`) |
| Validations | Multiple `toast.error` guards (`:634–693`) |
| Close guard | `window.confirm` unsaved changes (`:567`) |
| BOM off | `window.confirm` before removing components (`:693`) |
| Save | Insert/update product + toast success/error (`:775–780`) |

**Main daily task (edit one SKU):** Products → search → edit → change price → Save ≈ **4–5 taps** + field edits.

**Save failure:** `toast.error` with `describeSaveError`; load failure alert in form (`:1048+`).

**Destructive:** Status hide/show via toggle—**no confirm** (`:791`); BOM removal confirm only.

**States captured:** Seeded `products` rows; `products__1440` + `products__1440--dialog` (add/edit).

**Checked:** Required field messages, AI placeholder toasts, confirm on navigate away.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminProducts.tsx:634–647` | Many validation toasts in sequence—staff must fix fields blindly. | Inline field errors adjacent to inputs. |
| polish | `AdminProducts.tsx:567` | Only close uses confirm—deactivate product does not. | Confirm when hiding active SKU with open orders. |

**Accessibility:** Large form—needs skip link to Save; destructive BOM delete buttons should have aria-labels.

### merchandising — Merchandising (`/admin/merchandising`)

**Purpose / roles:** `AdminMerchandising` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminMerchandising.tsx`
- Primary heading: “”.
- Save/load errors: 1 `toast.error` site(s) (e.g. src/pages/admin/AdminMerchandising.tsx:148).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `merchandising__390`, `merchandising__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### catalogue-sync — Catalogue sync (`/admin/catalogue-sync`)

**Purpose / roles:** `AdminCatalogueSyncStatus` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminCatalogueSyncStatus.tsx`
- Primary heading: “”.
- Prominent buttons (sample): void load()} disabled=, void runImport()} disabled=, setJsonInput(PILOT_JSON_EXAMPLE)}>
              Load example.
- Save/load errors: 4 `toast.error` site(s) (e.g. src/pages/admin/AdminCatalogueSyncStatus.tsx:142, src/pages/admin/AdminCatalogueSyncStatus.tsx:150, src/pages/admin/AdminCatalogueSyncStatus.tsx:162).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `catalogue-sync__390`, `catalogue-sync__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### catalogue-approvals — Catalogue approvals (`/admin/catalogue-approvals`)

**Purpose / roles:** `ApprovalInbox` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/ApprovalInbox.tsx`
- Primary heading: “”.
- Tabs/triggers: }), , , Alias drafts, , Pricing drafts, , MOQ drafts.
- Prominent buttons (sample): void runAction(draft.draftId, () => APPROVE_BY_KIND[kind](draft.draftId))
                  }
                >, void runAction(draft.draftId, () =>
                      REJECT_BY_KIND[kind](draft.draftId, rejectReason),
                    )
                  }
                >, void load()} disabled=.
- Save/load errors: 3 `toast.error` site(s) (e.g. src/pages/admin/ApprovalInbox.tsx:32, src/pages/admin/ApprovalInbox.tsx:34, src/pages/admin/ApprovalInbox.tsx:178).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `catalogue-approvals__390`, `catalogue-approvals__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### pricing — Pricing Matrix (`/admin/pricing`)

**Purpose / roles:** Tier/slab matrix (`AdminPricing.tsx`, `App.tsx:313`, error boundary wrapped).

**UI inventory:** Product/tier grid, editable cells, save actions (`:65` save failure toast), load products (`:140`).

**Main daily task:** Adjust slab price → save—typically **3–4 taps** + numeric entry.

**Save failure:** `toast.error('Save failed: …')` (`:65`).

**Destructive:** None observed—cell updates only.

**States captured:** Seeded products + slabs; `pricing__390|1440`.

**Checked:** Empty product load, boundary crash fallback in `App.tsx`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | `AdminPricing.tsx:140` | Load failure is generic toast only—grid empty. | Full-page error with retry. |

**No other issues found** after reviewing save path and grid interactions.

**Accessibility:** Matrix keyboard navigation likely difficult—document expected workflow as mouse-first or add row search.

### finance-governance — Finance governance (`/admin/finance-governance`)

**Purpose / roles:** `FinanceGovernanceBoard` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/FinanceGovernanceBoard.tsx`
- Primary heading: “Finance governance”.
- Prominent buttons (sample): void runOperationsRelease(input)}
                  >
                    Grant operations clearance (Core GRANTED), void runOperationsReversal(input)}
                  >
                    Revoke operations clearance (Core REVOKED).
- Save/load errors: 2 `toast.error` site(s) (e.g. src/pages/admin/FinanceGovernanceBoard.tsx:163, src/pages/admin/FinanceGovernanceBoard.tsx:192).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `finance-governance__390`, `finance-governance__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### finance-board — Finance Release Board (`/admin/finance-board`)

**Purpose / roles:** `FinanceReleaseBoard` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/FinanceReleaseBoard.tsx`
- Primary heading: “Finance Release Board”.
- Dialogs: "₹" + n.toLocaleString("en-IN");

const isoNow = () => new Date().toISOString();

const FinanceReleaseBoard = () =>; Payment review #; ; Release to factory floor?; .
- Tabs/triggers: "₹" + n.toLocaleString("en-IN");

const isoNow = () => new Date().toISOString();

const FinanceReleaseBoard = () =>, , , , , , , .
- Prominent buttons (sample): void loadBoard()}
          >, setReviewOrder(o)}
                      aria-label=, setPushConfirm(o)}
                        aria-label=, void runReject()}
                aria-label="Reject payment and send buyer back for receipt"
              >, void runVerifyAction()}
              >
                Verify, setPushConfirm(null)}>
              Cancel.
- Inline alert region near line 445.
- Save/load errors: 4 `toast.error` site(s) (e.g. src/pages/admin/FinanceReleaseBoard.tsx:258, src/pages/admin/FinanceReleaseBoard.tsx:268, src/pages/admin/FinanceReleaseBoard.tsx:303).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** Modal/dialog confirms actions; check dialog Cancel paths.

**States captured:** `finance-board__390`, `finance-board__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### finance — Finance (`/admin/finance`)

**Purpose / roles:** Proforma/advance, credit, invoicing, returns, commissions (`AdminFinance.tsx`).

**UI inventory:**
| Section | Controls |
|--------|----------|
| Header | H1, ingress/egress links (`:903–915`) |
| Queue tabs | Proforma & advance, Credit approvals, Packed to invoice, Returns, Scrutiny, Commissions, Ledger (`:927–950`) |
| Policy panel | `StagedCommercialPolicyPanel` wallets/credit (`:957`) |
| Queue bodies | Per-queue tables, approve/reject, settlement forms, UTR fields (`:614–617` mandatory UTR for bank) |

**Main daily task (record advance):** Open Finance → validation queue → select order → enter amount/mode/UTR → verify ≈ **5+ taps** + typing (UTR cannot be auto-filled).

**Save failure:** Extensive `toast.error` paths including idempotent retry hints (`:430, 809`).

**Destructive:** Credit approve/deny—governed; returns settlement double-credit guard messages.

**States captured:** Seeded validation queue orders; `finance__1440` + dialog if payment modal opens.

**Checked:** Zero-value guards (`:657`), live order fetch abort (`:629`), commission RPC unavailable toast (`:477`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminFinance.tsx:926–950` | Seven queue tabs with counts—cognitive load for daily triage. | Default tab by role; “my queue” filter. |
| polish | `AdminFinance.tsx:477` | Commission payout shows Core RPC missing message—dead end in Central. | Hide tab when RPC unavailable. |

**Accessibility:** Queue tabs use `min-h-11` (`:940`)—good for touch; tables still wide on 390.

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
- Find button disabled until valid UUID — expose format hint near input.### users — User & Role Control (`/admin/users`)

**Purpose / roles:** Staff provisioning (`AdminUsers.tsx`, `App.tsx:352`).

**UI inventory:**
| Tab | Controls |
|-----|----------|
| Employees | Search, role filter, table: inline **role** `<select>`, sales exec **Switch**, commission %, **Revoke**, **Magic link**, **Archive** (`:400–603`) |
| Companies | Link card to Client Governance (`:615–632`) |
| Roles | Permission cards → **Edit Permissions** modal with checkboxes (`:676–731`) |
| **Invite modal** | Step 1–2: name*, email*, role*, department*, **Invite** (`:734+`) |
| **Access modal** | Archive/Revoke + reason* (`:924–987`) |

**Main daily task (invite staff):** Users → Invite → fill 4 fields → submit ≈ **3 taps** + typing (system does not pre-fill email).

**Save failure:** `toast.error` on invite, role save, permissions (`:232–354`).

**Destructive:** Archive modal warns “irreversible” (`:939–942`); requires reason (`:250`); Revoke keeps record.

**States captured:** Seeded `users` rows; `users__1440--dialog` invite modal capture.

**Checked:** Inline role change without confirm, magic link immediate send, permission matrix save.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| blocks work | `AdminUsers.tsx:485–497` | Role `<select>` saves on every change—mis-tap immediately mutates RBAC. | Save bar or confirm for role changes. |
| slows or confuses | `AdminUsers.tsx:567–575` | Revoke/Archive icons 14px with ~28px hit box. | Enlarge to 44px touch targets. |

**Accessibility:** Access modal traps focus; invite wizard should announce step changes.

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
- Touch targets on reminder button adequate.### moq — MOQ Rule Control (`/admin/moq`)

**Purpose / roles:** `AdminMOQ` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminMOQ.tsx`
- Primary heading: “MOQ Rule Control”.
- Dialogs: ; Create MOQ Rule; .
- Save/load errors: 3 `toast.error` site(s) (e.g. src/pages/admin/AdminMOQ.tsx:64, src/pages/admin/AdminMOQ.tsx:70, src/pages/admin/AdminMOQ.tsx:91).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** Modal/dialog confirms actions; check dialog Cancel paths.

**States captured:** `moq__390`, `moq__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### currency — Currency & Exchange Rates (`/admin/currency`)

**Purpose / roles:** `AdminCurrency` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminCurrency.tsx`
- Primary heading: “Currency & Exchange Rates”.
- Dialogs: ; Add Currency Pair; .
- Save/load errors: 3 `toast.error` site(s) (e.g. src/pages/admin/AdminCurrency.tsx:60, src/pages/admin/AdminCurrency.tsx:66, src/pages/admin/AdminCurrency.tsx:84).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** Modal/dialog confirms actions; check dialog Cancel paths.

**States captured:** `currency__390`, `currency__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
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
- Provide “Copy webhook URL” button with accessible name.### audit — Audit Trail (`/admin/audit`)

**Purpose / roles:** `AdminAudit` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminAudit.tsx`
- Primary heading: “Audit Trail”.
- Tabs/triggers: log.risk_level === "high" ||
  HIGH_RISK_ACTIONS.some((a) => log.action_type?.includes(a));

const AdminAudit = () =>, All Logs, , , .
- Save/load errors: 1 `toast.error` site(s) (e.g. src/pages/admin/AdminAudit.tsx:68).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `audit__390`, `audit__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### inventory — Factory Stock (`/admin/inventory`)

**Purpose / roles:** `AdminInventory` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminInventory.tsx`
- Primary heading: “Factory Stock”.
- Dialogs: ; Add Production Stock; .
- Save/load errors: 2 `toast.error` site(s) (e.g. src/pages/admin/AdminInventory.tsx:99, src/pages/admin/AdminInventory.tsx:111).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** Modal/dialog confirms actions; check dialog Cancel paths.

**States captured:** `inventory__390`, `inventory__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### support — Support queue (`/admin/support`)

**Purpose / roles:** `AdminSupport` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminSupport.tsx`
- Primary heading: “Support queue”.
- Prominent buttons (sample): void closeSupportTicket(t)} disabled=, Find complaint.
- Save/load errors: 3 `toast.error` site(s) (e.g. src/pages/admin/AdminSupport.tsx:133, src/pages/admin/AdminSupport.tsx:157, src/pages/admin/AdminSupport.tsx:167).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `support__390`, `support__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### logistics — Logistics & Capacity Settings (`/admin/logistics`)

**Purpose / roles:** `AdminLogistics` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminLogistics.tsx`
- Primary heading: “Logistics & Capacity Settings”.
- Prominent buttons (sample): deleteHoliday(h.id)}
                            disabled=.
- Save/load errors: 8 `toast.error` site(s) (e.g. src/pages/admin/AdminLogistics.tsx:61, src/pages/admin/AdminLogistics.tsx:79, src/pages/admin/AdminLogistics.tsx:96).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `logistics__390`, `logistics__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### notifications — Notifications (`/admin/notifications`)

**Purpose / roles:** `AdminNotifications` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminNotifications.tsx`
- Primary heading: “”.
- Tabs/triggers: projectOutboxRows(rows);

// ── Constants ──
const PRIORITY_STYLES: Record, 🔔 Event Templates, , 📡 Live Outbox, .
- Prominent buttons (sample): handleSaveTemplate(evt.id)} disabled=.
- Save/load errors: 4 `toast.error` site(s) (e.g. src/pages/admin/AdminNotifications.tsx:81, src/pages/admin/AdminNotifications.tsx:103, src/pages/admin/AdminNotifications.tsx:120).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `notifications__390`, `notifications__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### announcements — Premium Announcements (`/admin/announcements`)

**Purpose / roles:** `AdminAnnouncements` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminAnnouncements.tsx`
- Dialogs: =; .
- Save/load errors: 4 `toast.error` site(s) (e.g. src/pages/admin/AdminAnnouncements.tsx:72, src/pages/admin/AdminAnnouncements.tsx:101, src/pages/admin/AdminAnnouncements.tsx:112).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** Modal/dialog confirms actions; check dialog Cancel paths.

**States captured:** `announcements__390`, `announcements__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### display-management — Device & Display Management (`/admin/display-management`)

**Purpose / roles:** `DisplayManagement` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/DisplayManagement.tsx`
- Primary heading: “Device & Display Management”.
- Tabs/triggers: import("@/pages/admin/AssemblyTV"));
const DispatchTV = lazy(() => import("@/pages/admin/DispatchTV"));
const ReadyGoodsTV = lazy(() => import("@/pages/admin/ReadyGoodsTV"));

const Spin = () => (, Assembly TV, , Dispatch TV, , RGS TV, .
- Prominent buttons (sample): void assignRemotely()}
            disabled=, void copyCommand()}>.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `display-management__390`, `display-management__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### operator-inbox — WhatsApp work queue (`/admin/operator-inbox`)

**Purpose / roles:** Intake operators with `wa.intake.read` (`WhatsAppPermissionRoute` `App.tsx:357`). Default view: `WhatsAppWorkQueue`; full console via `?packet=` or `?view=all` (`OperatorInbox.tsx:24–84`).

**UI inventory (`WhatsAppWorkQueue.tsx`):**
| Section | Controls |
|--------|----------|
| Header | Title “WhatsApp work queue”, **Refresh**, optional **All conversations** (`:266+` region) |
| View tabs | Needs action / My tasks / Team / Completed counts (`WORK_QUEUE_VIEWS`) |
| Filters | Search, department, urgency toggles (`filtersOpen`) |
| Rows | Per customer group—expand; per task: **Open conversation**, **Claim**, **Assign**, **Release**, **Complete** (`:144+`) |
| **Assign dialog** | Select assignee, Cancel / Confirm (`:437–485`) |
| **Release dialog** | Reason textarea when override required, Cancel / Return (`:487–505`) |
| **Complete dialog** | Outcome textarea, Cancel / Complete (`:507–525`) |
| Notice banner | Success/error inline (`notice` state) |

**Main daily task (claim + reply):** Open inbox **1 tap** (if pinned) → **Claim** on task **1 tap** → **Open conversation** **1 tap** → back + reply in console (**2+**) ≈ **4–5 taps** before typing.

**Save failure:** `run()` catches errors → `ownershipErrorMessage` in notice (`:144–158`); queue refreshes.

**Destructive:** Release/complete require dialog; release may force **reason** (`needsOverrideReason` `:178–184`).

**States captured:** Mock WA permissions + seeded case tasks; `operator-inbox__390|1440`; optional `?packet=` capture for conversation chrome.

**Checked:** Permission loading gate (`OperatorInbox.tsx:35–40`), viewport height `SHELL_HEIGHT` (`:14`), dialog required fields, idempotency keys on claim.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `OperatorInbox.tsx:14, 50` | On phone admin shell, reply area height `calc(100dvh-10.5rem)` can clip composer above bottom nav. | Measure against real bottom nav; increase min-height for reply. |
| slows or confuses | `AdminLayout.tsx` (nav) | Inbox not in primary sidebar sections—discovery cost (cross-ref X-08). | Pin when `wa.intake.read`. |
| polish | `WhatsAppWorkQueue.tsx:437` | Assign dialog requires picking assignee from long list—no search in dialog. | Searchable combobox. |

**Accessibility:** Back to queue button has focus ring (`:57–58`); dialogs use Radix titles; task rows need unique accessible names (customer + task type).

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
- Same as operator-inbox.### production-legacy — Production Operations (`/admin/production`)

**Purpose / roles:** `AdminProduction` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminProduction.tsx`
- Primary heading: “Production Management”.
- Tabs/triggers: import("@/pages/admin/AssemblyManagement"));
const ReadyGoodsStore = lazy(() => import("@/pages/admin/ReadyGoodsStore"));
const DispatchManagement = lazy(() => import("@/pages/admin/DispatchManagement"));
const AdminInventory = lazy(() => import("@/pages/admin/AdminInventory"));
const OrderManagement = lazy(() => import("@/pages/admin/OrderManagement"));

const Spin = () => (, Production Queue, , Material Routing, , Ready Goods, , Physical Inventory.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `production-legacy__390`, `production-legacy__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### operations-legacy — Factory Control (`/admin/operations`)

**Purpose / roles:** `AdminOperations` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminOperations.tsx`
- Primary heading: “Factory Control”.
- Save/load errors: 11 `toast.error` site(s) (e.g. src/pages/admin/AdminOperations.tsx:146, src/pages/admin/AdminOperations.tsx:177, src/pages/admin/AdminOperations.tsx:193).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `operations-legacy__390`, `operations-legacy__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### packing-dispatch-legacy — Packing & Dispatch (`/admin/packing-dispatch`)

**Purpose / roles:** `AdminPackingDispatch` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AdminPackingDispatch.tsx`
- Prominent buttons (sample): void load()}>, void confirmPacked(order)}>, void moveToLoading(order)}>.
- Inline alert region near line 156.
- Save/load errors: 2 `toast.error` site(s) (e.g. src/pages/admin/AdminPackingDispatch.tsx:102, src/pages/admin/AdminPackingDispatch.tsx:118).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `packing-dispatch-legacy__390`, `packing-dispatch-legacy__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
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
- Add keyboard-reachable Retry (today auto-poll only).### inventory-receiving — Receiving & inwarding (`/admin/inventory-receiving`)

**Purpose / roles:** `InventoryReceiving` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/InventoryReceiving.tsx`
- Primary heading: “Receiving & inwarding”.
- Prominent buttons (sample): void load()} disabled=, setFilter(value)} className="capitalize">, void confirmTask(task)}>, void finalise()}>, void submit()}>, void resolve(discrepancy)}>.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `inventory-receiving__390`, `inventory-receiving__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### sales-hub — Sales Performance Hub (`/admin/sales-hub`)

**Purpose / roles:** `SalesPerformanceHub` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/SalesPerformanceHub.tsx`
- Primary heading: “Sales Performance Hub”.
- Dialogs: ; ; .
- Tabs/triggers: , Watchlist, , Interactions, .
- Prominent buttons (sample): setShowAdviceModal(true)} className="gap-2" disabled=, setShowReturnModal(true)} className="gap-2" disabled=.
- Save/load errors: 4 `toast.error` site(s) (e.g. src/pages/admin/SalesPerformanceHub.tsx:233, src/pages/admin/SalesPerformanceHub.tsx:239, src/pages/admin/SalesPerformanceHub.tsx:253).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** Modal/dialog confirms actions; check dialog Cancel paths.

**States captured:** `sales-hub__390`, `sales-hub__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### 3pcs-store — 3rd Party Store (`/admin/3pcs-store`)

**Purpose / roles:** `ThirdPartyStore` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/ThirdPartyStore.tsx`
- Primary heading: “3rd Party Store (3PCS)”.
- Prominent buttons (sample): void fetchData()} disabled=, void handleComplete(item)}
                          disabled=.
- Save/load errors: 2 `toast.error` site(s) (e.g. src/pages/admin/ThirdPartyStore.tsx:54, src/pages/admin/ThirdPartyStore.tsx:88).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `3pcs-store__390`, `3pcs-store__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### 3pgs-procurement-queue — 3PGS procurement queue (`/admin/3pgs-procurement-queue`)

**Purpose / roles:** `ThreePgsProcurementQueue` — Typical role mock: STORE_3RD_PARTY.

**UI inventory (source):**
- Source: `src/pages/admin/ThreePgsProcurementQueue.tsx`
- Primary heading: “3PGS procurement queue”.
- Prominent buttons (sample): void fetchData()} disabled=, void handleReserveStock(requirement)}
                        >
                          Reserve stock (, void handleIssueStock(requirement, reservation)}
                          >
                            Issue to P&amp;A, void handleAcknowledgeReceipt(issueEvent)}
                        >
                          Acknowledge receipt, void handleRaiseRequirement(row)}
                        >
                          Raise procurement requirement, void handleAssignVendor(requirement.id)}
                        >
                          Assign vendor.
- Save/load errors: 14 `toast.error` site(s) (e.g. src/pages/admin/ThreePgsProcurementQueue.tsx:311, src/pages/admin/ThreePgsProcurementQueue.tsx:322, src/pages/admin/ThreePgsProcurementQueue.tsx:327).

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Failures surface via `toast.error` in component (see inventory line refs).

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `3pgs-procurement-queue__390`, `3pgs-procurement-queue__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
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
- Bottom nav Home active — OK for satellite role.### 3pgs-mobile-urgent — 3PGS urgent queue (`/admin/3pgs-mobile-urgent`)

**Purpose / roles:** `ThreePgsMobileUrgent` — Typical role mock: STORE_3RD_PARTY.

**UI inventory (source):**
- Source: `src/pages/admin/ThreePgsMobileUrgent.tsx`
- Primary heading: “3PGS urgent queue”.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `3pgs-mobile-urgent__390`, `3pgs-mobile-urgent__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### intelligence-overview — Intelligence overview (`/admin/intelligence`)

**Purpose / roles:** `IntelligenceOverview` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/intelligence/IntelligenceOverview.tsx`

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `intelligence-overview__390`, `intelligence-overview__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### intelligence-orders-risk — Intelligence — orders risk (`/admin/intelligence/orders-risk`)

**Purpose / roles:** `IntelligenceOrdersRisk` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/intelligence/IntelligenceOrdersRisk.tsx`

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `intelligence-orders-risk__390`, `intelligence-orders-risk__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### intelligence-finance-collections — Intelligence — finance collections (`/admin/intelligence/finance-collections`)

**Purpose / roles:** `IntelligenceFinanceCollections` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/intelligence/IntelligenceFinanceCollections.tsx`

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `intelligence-finance-collections__390`, `intelligence-finance-collections__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### intelligence-production-inventory — Intelligence — production & inventory (`/admin/intelligence/production-inventory`)

**Purpose / roles:** `IntelligenceProductionInventory` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/intelligence/IntelligenceProductionInventory.tsx`

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `intelligence-production-inventory__390`, `intelligence-production-inventory__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### intelligence-trace-dispatch — Intelligence — trace & dispatch (`/admin/intelligence/trace-dispatch`)

**Purpose / roles:** `IntelligenceTraceDispatch` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/intelligence/IntelligenceTraceDispatch.tsx`

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `intelligence-trace-dispatch__390`, `intelligence-trace-dispatch__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### intelligence-whatsapp-support — Intelligence — WhatsApp support (`/admin/intelligence/whatsapp-support`)

**Purpose / roles:** `IntelligenceWhatsAppSupport` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/intelligence/IntelligenceWhatsAppSupport.tsx`

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `intelligence-whatsapp-support__390`, `intelligence-whatsapp-support__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### intelligence-compliance-governance — Intelligence — compliance & governance (`/admin/intelligence/compliance-governance`)

**Purpose / roles:** `IntelligenceComplianceGovernance` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/intelligence/IntelligenceComplianceGovernance.tsx`

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `intelligence-compliance-governance__390`, `intelligence-compliance-governance__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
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
- Each card should be a single focusable link with descriptive name.### target-vs-actual — Target vs Actual (`/admin/target-vs-actual`)

**Purpose / roles:** `TargetVsActual` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/TargetVsActual.tsx`
- Primary heading: “”.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `target-vs-actual__390`, `target-vs-actual__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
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
- Redirect may disorient screen readers — document canonical URL in nav.### customer-360 — Customer 360 (`/admin/clients/:companyId`)

**Purpose / roles:** Canonical company read model (`Customer360Page.tsx`, `App.tsx:309`). Audit fixture aligned to mock company `20000000-0000-4000-8000-00000000c001` in pass-3 capture.

**UI inventory:**
| Section | Content |
|--------|---------|
| Header | Back link, H1, company UUID in `<code>` (`:136–143`), **Refresh** |
| Profile card | Business name, status, GST, phone, address, credit, wallet, outstanding (`:150–188`) |
| Orders card | Table or empty; links to order-mgmt (`:191–249`) |
| Support tickets | Table; sales variant **Escalate to support** (`:252–294`) |
| Additional slices | Finance, WhatsApp, intelligence signals (lower in file)—each with `availabilityBadge` |

**Dialog:** `SalesSupportEscalationDialog` (sales variant only) (`:676–678`).

**Main daily task (check account health):** Directory → **Customer 360** **2 taps**; scan cards—no edit on admin 360 (read-mostly).

**Save failure:** Per-slice `SliceUnavailable` / “Read error” badge (`:39, 103+`); refresh re-runs hook.

**Destructive:** None on admin variant.

**States captured:** Fixture company seeded; `customer-360__390|1440`.

**Checked:** UUID shown to staff (`:141–142`), slice availability states, order deep links.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `Customer360Page.tsx:141–143` | Raw `companyId` UUID in subtitle—engineering identifier. | Show business name only; hide UUID behind “Copy ID”. |
| polish | `Customer360Page.tsx:237` | Order status shown as raw enum string. | `statusWords` helper for consistency. |

**Accessibility:** Back button is first focusable; tables need captions or aria-labels on dense mobile.

### sales-client-360 — Sales Customer 360 (`/sales/clients/00000000-0000-4000-8000-00000000c360`)

**Purpose / roles:** `Customer360Page` — Typical role mock: SALES_EXECUTIVE.

**UI inventory (source):**
- Source: `src/pages/admin/Customer360Page.tsx`
- Primary heading: “Customer 360 access blocked”.
- Prominent buttons (sample): void refresh()}>
          Refresh, setSupportDialogOpen(true)}>
                  Escalate to support.

**Main daily task:** Open route from workspace nav → use primary list/action on page; **~2–4 taps** before typed input (varies by role).

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `sales-client-360__390`, `sales-client-360__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### assembly-tv-admin — Assembly TV (`/admin/assembly-tv`)

**Purpose / roles:** `AssemblyTV` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/AssemblyTV.tsx`
- Primary heading: “ASSEMBLY”.

**Main daily task:** Kiosk/wall display — **0 taps** (read-only); pairing via Display Management.

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `assembly-tv-admin__1920` only`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### rgs-tv-admin — RGS TV (`/admin/rgs-tv`)

**Purpose / roles:** `ReadyGoodsTV` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/ReadyGoodsTV.tsx`
- Primary heading: “📦 RGS LIVE BOARD”.
- Inline alert region near line 228.

**Main daily task:** Kiosk/wall display — **0 taps** (read-only); pairing via Display Management.

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `rgs-tv-admin__1920` only`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### dispatch-tv-admin — Dispatch TV (`/admin/dispatch-tv`)

**Purpose / roles:** `DispatchTV` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/DispatchTV.tsx`

**Main daily task:** Kiosk/wall display — **0 taps** (read-only); pairing via Display Management.

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `dispatch-tv-admin__1920` only`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### 3pgs-tv-admin — 3PGS TV (`/admin/3pgs-tv`)

**Purpose / roles:** `ThreePgsTV` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/pages/admin/ThreePgsTV.tsx`
- Primary heading: “3PGS store”.
- Inline alert region near line 96.

**Main daily task:** Kiosk/wall display — **0 taps** (read-only); pairing via Display Management.

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `3pgs-tv-admin__1920` only`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### tv-arabic-sweets — Arabic Sweets Line TV (`/tv/arabic-sweets`)

**Purpose / roles:** `FactoryTVModule` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/components/FactoryTVModule.tsx`

**Main daily task:** Kiosk/wall display — **0 taps** (read-only); pairing via Display Management.

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `tv-arabic-sweets__1920` only`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### tv-chocolate — Chocolate Line TV (`/tv/chocolate`)

**Purpose / roles:** `FactoryTVModule` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/components/FactoryTVModule.tsx`

**Main daily task:** Kiosk/wall display — **0 taps** (read-only); pairing via Display Management.

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `tv-chocolate__1920` only`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### tv-fusion — Fusion Sweets Line TV (`/tv/fusion`)

**Purpose / roles:** `FactoryTVModule` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/components/FactoryTVModule.tsx`

**Main daily task:** Kiosk/wall display — **0 taps** (read-only); pairing via Display Management.

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `tv-fusion__1920` only`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### tv-bakery — Bakery Line TV (`/tv/bakery`)

**Purpose / roles:** `FactoryTVModule` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/components/FactoryTVModule.tsx`

**Main daily task:** Kiosk/wall display — **0 taps** (read-only); pairing via Display Management.

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `tv-bakery__1920` only`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### tv-nuts — Nuts & Dry Fruits Line TV (`/tv/nuts`)

**Purpose / roles:** `FactoryTVModule` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/components/FactoryTVModule.tsx`

**Main daily task:** Kiosk/wall display — **0 taps** (read-only); pairing via Display Management.

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `tv-nuts__1920` only`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### tv-rgs — RGS LIVE BOARD TV (`/tv/rgs`)

**Purpose / roles:** `FactoryTVModule` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/components/FactoryTVModule.tsx`

**Main daily task:** Kiosk/wall display — **0 taps** (read-only); pairing via Display Management.

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `tv-rgs__1920` only`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### tv-packing — Packing & Assembly TV (`/tv/packing`)

**Purpose / roles:** `FactoryTVModule` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/components/FactoryTVModule.tsx`

**Main daily task:** Kiosk/wall display — **0 taps** (read-only); pairing via Display Management.

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `tv-packing__1920` only`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### tv-dispatch — Dispatch wall TV (`/tv/dispatch`)

**Purpose / roles:** `FactoryTVModule` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/components/FactoryTVModule.tsx`

**Main daily task:** Kiosk/wall display — **0 taps** (read-only); pairing via Display Management.

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `tv-dispatch__1920` only`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### tv-3pgs — 3PGS store TV (`/tv/3pgs`)

**Purpose / roles:** `FactoryTVModule` — Admin staff shell (SUPER_ADMIN mock unless noted).

**UI inventory (source):**
- Source: `src/components/FactoryTVModule.tsx`

**Main daily task:** Kiosk/wall display — **0 taps** (read-only); pairing via Display Management.

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `tv-3pgs__1920` only`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).
### not-found — Not found (`/does-not-exist-route`)

**Purpose / roles:** `NotFound` — Public route.

**UI inventory (source):**
- Source: `src/pages/NotFound.tsx`
- Primary heading: “404”.

**Main daily task:** Land via bad bookmark — **1 tap** to follow recovery link.

**Save failure:** Errors use inline `role="alert"` or empty state; verify in live UAT.

**Destructive / confirm:** No confirm dialog found — primary actions may be one-tap; verify irreversible steps in UAT.

**States captured:** `not-found__390`, `not-found__1440`; mock seeding per v2/v3 harness (lists may still be empty if table not mocked).

**Findings:**

_No additional defects filed beyond structure review._

**What we checked:** headings, dialogs/sheets, `toast.error` / `window.confirm` / AlertDialog usage, tab layout, and screenshot empty vs seeded state.

**Accessibility:** Keyboard focus on primary inputs/buttons; touch targets ≥44px on floor/TV where applicable; avoid color-only status (use text badges).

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