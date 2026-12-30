# Central Admin Web — UI/UX audit (30 Dec 2026)

**Repository:** `oasisbaklawa2006/Oasis-Baklawa-Central`  
**Baseline:** `main` @ `6c49502`  
**Scope:** Report only. No application code, migrations, or production data access.  
**Standard:** Reduce staff thinking effort — every screen should answer: what is this for, what needs me now, what do I tap, did it work?

## Methodology

- **Routes** taken from `src/App.tsx`; **menu** from `src/components/AdminLayout.tsx` (full coverage, no sampling).
- **Screenshots:** Local `vite preview` build of baseline, captured with Playwright. **Mock data only:** Supabase HTTP intercepted; empty lists / synthetic `SUPER_ADMIN` identity `ux-audit-mock@oasis-disposable.test` (no production sign-in, no customer PII in shots).
- **Viewports:** `390×844`, `1440×900`, and `1920×1080` for wall/TV routes — files under `docs/ux/screenshots/<slug>__<width>.png`.
- **Findings** combine screenshot review, automated layout heuristics from prior Playwright tooling patterns, and line-level code review. Severity: **blocks work** / **slows or confuses** / **polish**.

### Screenshot limitations (stated explicitly)

| Surface | Note |
|--------|------|
| `/security/mfa`, `/security/wa-exceptions` | **Could not render authenticated MFA/security flows** — unauthenticated capture redirects to public `/login` (buyer entry). See entry section. |
| `/admin/operator-inbox`, `/admin/whatsapp` | Mock session lacks Core RBAC grant `wa.intake.read`; screenshot documents **permission-denied** empty state (valid for RBAC UX, not live queue). |
| Customer / sales 360 | Mock company id; empty related records. |
| TV kiosk routes | Mock `TvDeviceRoute` staff session; boards show empty/loading-safe states. |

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
| X-06 | blocks | `workspaces.ts:37`; matrix notes | Operations workspace **lands on `/admin/execution-command-center`** (redirects away; quarantined). | Point landing to `live-work-queues` or role-specific home (`roleHome.ts`). |
| X-07 | slows | `AdminLayout.tsx:242–267` | Primary routes live in collapsed **“All tools”**; mobile uses workspace rail. | Default-expand or pin `roleHome` cards into sidebar top. |
| X-08 | slows | `AdminLayout.tsx:217–237` | **WhatsApp Inbox** not in `navSections` / ⌘K palette. | Add to Governance/Customers section when `wa.intake.read`. |
| X-09 | slows | `App.tsx` intelligence routes; `AdminLayout` | **`/admin/intelligence/*`** not in sidebar. | Nav entry when `management_reporting` module allowed. |
| X-10 | slows | `AdminLayout.tsx:85`, `118`; `routeAccess.ts` | `dispatch-mgmt` uses `moduleKey: "packing"` while route guard uses **`dispatch`**. | Align module keys across nav, guards, and matrix. |
| X-11 | blocks | `roleAccess.ts:74–75` | **`SALES_EXECUTIVE`** has empty module list → empty shell if they hit `/admin`. | Redirect to `/sales/dashboard` or grant minimal modules. |
| X-12 | slows | `AdminLayout.tsx:98–100` | Three nav items differ only by `?view=` on **order-management**. | One nav entry + in-page tabs. |
| X-13 | polish | `AdminLayout.tsx:112` | **Customer timeline preview** listed beside production tools. | Move to Governance diagnostics group. |

### Terminology & mental models

| ID | Sev | Location | Staff experience | Proposed fix |
|----|-----|----------|------------------|--------------|
| X-14 | slows | `AdminLayout.tsx:81`; `AdminDashboard.tsx:400` | Nav **“Executive Dashboard”** → `/admin/heartbeat` but H1 **“Command Center”**. | One product name everywhere. |
| X-15 | blocks | `AdminDashboard.tsx:401` | Subtitle **“Super Admin — Full system authority”** for all viewers of heartbeat. | Role-aware subtitle. |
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

## Ranked fix plan (PR-sized batches)

| Batch | Theme | Items | Needs Core? |
|-------|--------|-------|-------------|
| **1** | Nav dedupe & labels | X-01, X-02, X-04, X-05, X-12, X-18 | No |
| **2** | Workspace landing & role holes | X-06, X-11, dispatch `moduleKey` X-10 | No |
| **3** | Executive / naming consistency | X-14, X-15, X-16, X-17 | No |
| **4** | App-Verse Home IA | X-19, X-07, intelligence nav X-09, WhatsApp nav X-08 | No (WA nav needs RBAC flag only) |
| **5** | Operator inbox discoverability | X-08, prominent “All conversations”, breadcrumb | No |
| **6** | Governance / audit surfacing | X-05, X-13, `hideAdvancedGovernance` + dispatch audit boards | No |
| **7** | SPA / polish | X-21, X-22, icons X-03, preview badges | No |
| **8** | WhatsApp RBAC empty state | Clearer “request access” CTA with copy-safe permission name | Possibly (permission grant UX copy) |
| **9** | Order / pool empty data UX | Richer empty states when queues zero (cross-page) | Some read models |

---

## Page-by-page catalog

Screenshot paths: `screenshots/<slug>__390.png`, `__1440.png`, and `__1920.png` for TV rows.

### 1. Entry

| Page | Purpose / roles | Screenshots | Findings |
|------|-----------------|-------------|----------|
| **Buyer entry** `/login` | Public B2B front door; buyers | `login__*` | **polish** X-17: staff entry is easy to miss (“Admin Access” footer only). `AuthEntry.tsx:152–159`. |
| **Staff login** `/staff/login` | Oasis employees | `staff-login__*` | **polish:** Blocker overlay “Securing your Oasis session…” lacks step text — `StaffLogin.tsx:174–178`. **polish:** Buyer error mapper reused — `StaffLogin.tsx:8`. |
| **Password reset** `/reset-password` | Staff recovery | `reset-password__*` | No issue found on mock capture; confirm success redirect toast in live UAT. |
| **MFA setup** `/security/mfa` | Authenticator enrolment (`AUTHENTICATOR_ROLES`) | `security-mfa__*` | **Could not render:** redirects to `/login` without session. Add return URL hint on staff login. |
| **Not found** `*` | Unknown URLs | `not-found__*` | No issue found. |
| **App-Verse Home** `/admin` | Role command view; all admin modules | `appverse-home__*` | PR #783 **improved** scanability (What needs me now + 3 actions). **slows** X-19 duplicate destinations in `<details>`. **slows:** Governance boards still discoverable only via All tools for some roles. |

### 2. Command

| Page | Purpose / roles | Screenshots | Findings |
|------|-----------------|-------------|----------|
| **Management CMD** | Exec reporting (`management_reporting`) | `management-command-center__*` | **slows:** Intelligence competencies not linked from sidebar (X-09). Page IA acceptable on empty mock. |
| **Heartbeat / Executive Dashboard** | Ops metrics (`cmd_war_room`) | `heartbeat__*` | **blocks** X-15 misleading super-admin subtitle. **slows** X-14 naming mismatch with nav. |
| **Production board** | HOD / prod handheld (`OPERATIONS_CONTROLLER_ROLES`) | `operations-controller__*` | No issue found on empty mock; confirm department filter visible for HOD roles (code: `OperationsController.tsx`). |
| **Packing & Assembly wall** | Floor wall roles | `packing-floor__*` | No issue found empty; route gated by `canOpenPackingFloor` — document in onboarding. |
| **Assembly tasks** | Assembly managers | `assembly-tasks__*` | **slows** nav duplicate X-01. Title **“Packing & Assembly operations”** vs nav “Assembly board” — `AssemblyManagement.tsx:563`. |
| **Dispatch mgmt** | Dispatch supervisors | `dispatch-mgmt__*` | **slows** X-02 duplicate nav. Empty state copy clear (“No order is waiting for a shipment”). |
| **Live work queues** | CMD queue ops | `live-work-queues__*` | No issue found empty; prefer as Operations workspace landing X-06. |
| **Entity graph explorer** | Trace/debug (`cmd_war_room`) | `entity-graph-explorer__*` | **polish:** Advanced tool; should live under Governance diagnostics (X-13 pattern). |

### 3. Operations

| Page | Purpose / roles | Screenshots | Findings |
|------|-----------------|-------------|----------|
| **Carton explorer** | Trace context | `carton-explorer__*` | No issue found empty. |
| **Reservation board (audit)** | Inventory audit | `reservation-board__*` | **slows** X-05 audit label drift. **polish** X-21 full-page link. |
| **Stock finalization (audit)** | Inventory audit | `stock-finalization__*` | **slows** X-05. |
| **Scan timeline** | Scan evidence | `scan-timeline__*` | No issue found empty. |
| **Central Order Pool** | Order command (`orders`) | `central-pool__*` | No issue found empty; critical path — ensure skeleton distinguishes loading vs zero orders (live UAT). |
| **Order management** (+ prod/packing views) | Pipeline | `order-management__*`, `order-management-production__*`, `order-management-packing__*` | **slows** X-12 triple nav entries. Views share one shell — OK if nav deduped. |
| **Accounts & release** | Finance gate | `accounts-release__*` | No issue found empty. |
| **Exceptions** | Ops exceptions | `exceptions__*` | No issue found empty. |
| **Ready Goods** + RGS suite | Store / RGS roles | `ready-goods__*`, `ready-goods-stock__*`, `ready-goods-day-close__*`, `ready-goods-reports__*`, `production-demand-planner__*` | No issue found on empty mock; day-close is high-stakes — confirm destructive confirm modals in live UAT. |
| **3PGS packing material** | 3P satellite | `3pgs-packing-material__*` | No issue found empty. |
| **Store coordination** | Retail coordination | `store-coordination__*` | No issue found empty. |
| **Label command center** | Labels | `label-command-center__*` | No issue found empty. |
| **Customer timeline preview** | Staff preview only | `customer-timeline-preview__*` | **slows** X-13 mixed with ops tools; page warns not public — good. |
| **Operational search** | Global search | `operational-search__*` | No issue found empty. |
| **Golden Chain Operator** | Dispatch wizard | `golden-chain-operator__*` | Complex wizard; empty mock shows step chrome — retest with seeded order in UAT. |
| **Dispatch readiness/completion/finalization (audit)** | Governance | `dispatch-readiness__*`, etc. | **slows** X-05; intelligence nav uses shorter labels (X-05 cousin). |
| **Security Gate** | Gate roles | `security-gate__*` | Hidden for pure dispatch roles in nav — correct. No issue found empty. |

### 4. Governance

| Page | Purpose / roles | Screenshots | Findings |
|------|-----------------|-------------|----------|
| **Clients** | CRM | `clients__*` | No issue found empty. |
| **Customer 360** `/admin/clients/:id` | Account view | `customer-360__*` | Mock empty sections; verify tab order matches sales workflow in UAT. |
| **Gifting enquiries** | CRM | `gifting-enquiries__*` | No issue found empty. |
| **Products / merchandising / catalogue** | Catalogue authority | `products__*`, `merchandising__*`, `catalogue-sync__*`, `catalogue-approvals__*` | No issue found empty. |
| **Pricing** | Commercial | `pricing__*` | Wrapped in error boundary in `App.tsx` — good safety. |
| **Finance governance (audit)** | Audit board | `finance-governance__*` | **slows** X-05. |
| **Finance release board / Finance** | Finance ops | `finance-board__*`, `finance__*` | No issue found empty. |
| **Commercial complaints** `/admin/finance/complaints` | Finance + bridge | `commercial-complaints__*` | Role-gated in nav — OK. |
| **Users** | Admin | `users__*` | No issue found empty. |
| **Sales console** `/sales/dashboard` | Sales roles | `sales-console__*` | Separate shell from admin — OK. |
| **Sales client 360** | Sales | `sales-client-360__*` | Mock empty. |

### 5. System

| Page | Purpose / roles | Screenshots | Findings |
|------|-----------------|-------------|----------|
| **MOQ / Currency / Settings** | Config | `moq__*`, `currency__*`, `settings__*` | No issue found. |
| **Audit trail** | Compliance | `audit__*` | No issue found empty. |
| **Factory stock** | Inventory admin | `inventory__*` | No issue found empty. |
| **Support / Logistics / Notifications / Announcements** | Ops support | respective `__*` | No issue found empty. |
| **Display management** | TV registry | `display-management__*` | **polish** X-22 preview labeling. |

### 6. Not in main menu (routed)

| Page | Purpose / roles | Screenshots | Findings |
|------|-----------------|-------------|----------|
| **WhatsApp** `/admin/operator-inbox`, `/admin/whatsapp` | Intake operators | `operator-inbox__*`, `whatsapp__*` | Mock shows **RBAC denial** — good error, **slows** discoverability X-08. PR #785/#786 phone tools not visible in denial state. |
| **Legacy consoles** `production`, `operations`, `packing-dispatch` | Superseded admin tabs | `production-legacy__*`, etc. | **slows:** Still reachable by URL; dense tab UI — recommend hide from menu & home (see menu proposal). |
| **Department** | Legacy | `department__*` | No issue found; confirm deprecation messaging. |
| **Inventory receiving** | Warehouse | `inventory-receiving__*` | No issue found empty. |
| **Sales hub** | Performance | `sales-hub__*` | No issue found empty. |
| **3PCS store / 3PGS queues** | Satellite | `3pcs-store__*`, `3pgs-procurement-queue__*`, `3pgs-visibility__*`, `3pgs-mobile-urgent__*` | No issue found empty. |
| **Intelligence \*** | Management analytics | `intelligence-*__*` | **slows** X-09 no sidebar; shells consistent inside hub. |
| **App-Verse launch** | Destination index | `appverse-launch__*` | **polish:** Linked as small text inside home details — elevate (X-19 area). |
| **Target vs actual** | Reporting | `target-vs-actual__*` | No issue found empty. |
| **Execution third-party** | 3P queue | `execution-third-party__*` | No issue found empty. |

### 7. Wall screens & admin TV

| Page | Purpose / roles | Screenshots | Findings |
|------|-----------------|-------------|----------|
| **`/tv/*` factory lines** | TV device roles | `tv-arabic-sweets__1920`, `tv-chocolate__1920`, `tv-fusion__1920`, `tv-bakery__1920`, `tv-nuts__1920` | Empty mock readable at 1080p; PR #782 dispatch/TV money-field hiding not shown on prod TVs. |
| **`/tv/rgs`, `/tv/packing`, `/tv/dispatch`, `/tv/3pgs`** | Estate TVs | `tv-rgs__1920`, etc. | No issue found on empty boards; verify contrast at distance in physical UAT. |
| **Admin TV previews** `/admin/*-tv` | In-app TV preview | `assembly-tv-admin__1920`, `rgs-tv-admin__1920`, `dispatch-tv-admin__1920`, `3pgs-tv-admin__1920` | Labels mark internal preview — align with Display Management copy X-22. |

---

## Duplicate / dead / preview menu entries (checklist)

| Item | Verdict |
|------|---------|
| `assembly-tasks` ×2 | **Duplicate** — fix X-01 |
| `dispatch-mgmt` ×2 | **Duplicate** — fix X-02 |
| `*(audit)*` nav suffixes | **Inconsistent** with page titles — X-05 |
| `customer-timeline-preview`, `customer-timeline-preview` path | **Preview** — relabel / regroup |
| `execution-command-center` | **Dead landing** — X-06 |
| `cmd-war-room`, `orders` → redirects | **Bookmark-only** |
| `production` / `operations` / `packing-dispatch` legacy | **Candidate hide** |
| Intelligence routes | **Orphan** (no nav) — X-09 |

---

## Appendix — screenshot index

All files live under `docs/ux/screenshots/` (187 PNGs at capture time). Slug aligns with tables above; TV routes include `__1920.png` only.

**Gate:** Draft PR contains **only** this report and screenshots. No app code changes. Programme stage not cleared — evidence is `code` audit + mock screenshots only; physical UAT and production sign-in remain out of scope.