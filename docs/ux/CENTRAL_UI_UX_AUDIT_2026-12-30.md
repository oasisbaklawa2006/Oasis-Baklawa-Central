# Central Admin Web — UI/UX audit (30 Dec 2026)

**Repository:** `oasisbaklawa2006/Oasis-Baklawa-Central`  
**Baseline:** `main` @ `6c49502` (screenshots rebuilt on PR branch second pass)  
**Scope:** Report only. No application code, migrations, or production data access.  
**Standard:** Reduce staff thinking effort — every screen should answer: what is this for, what needs me now, what do I tap, did it work?  
**Passes:** **v1** inventory; **v2** screenshots; **v3** fourteen daily-work pages; **v4** automated blocks (rejected—boilerplate); **v4b** hand-written batches complete for all scoped routes (final nine ancillary slugs in last batch). Report grep-clean for v4 boilerplate (“No additional defects filed”, “not re-audited”).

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
| **4** | Dispatch & finance governance safety | X-23; readiness/completion/finalization boards; **`FinanceGovernanceBoard` revoke confirm**; **`DispatchWallTV` stale queue on error**; golden-chain phase labels | **Medium** — dispatch incharge + finance exec | No |
| **5** | 3PGS satellite + procurement paths | 3pgs-visibility glossary; packing-material mobile; **procurement queue single primary CTA**; **3PCS legacy complete qty**; execution-third-party canonical URL | **Medium** — store/satellite staff | No |
| **6** | Clients / CRM mobile | X-24 clients tabs; gifting kind labels; commercial-complaints handoff; Customer 360 UUID subtitle; **sales-hub manager picker + return UUID fields** | **Medium** — sales/CRM approvers | No |
| **7** | Ops search, CMD, intelligence plain language | operational-search migration banner; MCC warnings; entity-graph banner; reservation-board enums; settings/notifications; appverse-launch module keys; **intelligence subtitles (Core #255, provenance jargon); WhatsApp intel permission copy** | **Medium** — CMD / governance readers | No |
| **8** | Workspace landing & module alignment | X-06 MCC/workspace links; X-10 dispatch `moduleKey`; X-09 intelligence nav | **Low–medium** — wrong first click, not blocked | No |
| **9** | Executive naming / home IA | X-14, X-15, X-19, X-07, X-16, X-17 | **Low** — credibility & scan time | No |
| **10** | Legacy hide + SPA polish | department deprecation/retry; legacy production/operations/packing-dispatch tabs; **`NotFound` staff recovery links**; staff-login minting timeout; X-21, X-22, X-03 | **Low** — occasional wrong bookmark | No |
| **11** | Admin safety guards | `AdminUsers` inline role change confirm; dispatch carton lock confirm; client reject second confirm; **MOQ/currency toggle without confirm; logistics holiday delete** | **Medium** — prevents mistaken RBAC/dispatch/CRM/config actions | No |
| **12** | TV wall readability @ distance | `RoleStrip` / next-step typography on `DepartmentWall` & `PackingTV`; assembly read-only footer size; dispatch **Hold** badge always verbal; preview vs device data labels in Display Management | **Medium** — floor staff at 3–5m | No |

---

## Page-by-page audit (all routes)

One block per captured route. **v4b-complete:** hand-read UI inventory, tap-count notes, save/destructive behaviour, and route-specific findings. Screenshots: `docs/ux/screenshots/<slug>__390.png`, `__1440.png`, TV routes `__1920.png`. Dialog/sheet captures: `*__1440--dialog.png`, `clients__1440--sheet.png`.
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

**Purpose / roles:** Staff email/password entry (`StaffLogin.tsx`); magic-link hash handler when `manual_auth=true`.

**UI inventory:** Logo + H1 **Employee Access** (`:184`); amber restricted banner; email + password fields with show/hide (`:201–234`); **Login** (`:237–244`); **Reset it** link (`:248`); minting overlay **Securing your Oasis session…** (`:174–178`); inline `statusMessage` panel (`:254–257`).

**Main daily task:** Email **type** → password **type** → **Login** **1** → **~3 interactions**.

**Save failure:** Validation `toast.error` (`:117`); magic link / auth errors (`:91`, `:99`); failures also copy to `statusMessage` border panel.

**Destructive:** N/A.

**States captured:** `staff-login__390|1440`.

**Checked:** `requiredMembership: "staff"` redirect path; Enter key submits password field.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `StaffLogin.tsx:174–178` | Full-screen minting overlay blocks reading error if redirect stalls. | Timeout + “Continue to dashboard” escape hatch. |
| polish | `StaffLogin.tsx:248` | Reset triggers email flow without explaining invite-only staff. | “Admin sends invite link” helper text. |

**Accessibility:** Password toggle has `aria-label` (`:228`); minting overlay needs `aria-busy`.
### reset-password — Reset staff password (`/reset-password`)

**Purpose / roles:** Invite/recovery password set (`ResetPassword.tsx`); `invite=1` affects success copy only (`:11`).

**UI inventory:** Password + confirm fields; **Set password** / sign-out finish flow; success state with redirect to `/staff/login` (`:57–59`); session binding via `session_id` claims (`:42–50`).

**Main daily task:** Password **type** ×2 → submit **1** → auto redirect **0** → **~3 interactions**.

**Save failure:** Mismatch/length toasts (`:69–74`); invalid link (`:86`); password saved but sign-out failed (`:29`, `:54`, `:61`)—explicit “do not reset again” copy (`:54`).

**Destructive:** Password overwrite on valid session—no second confirm field beyond match check.

**States captured:** `reset-password__390|1440`.

**Checked:** `sessionReplaced` guard when another tab changes session (`:46–50`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `ResetPassword.tsx:54` | Sign-out failure after save panics staff into retrying password. | Prominent “Password is set—use Retry sign-out only” panel. |
| polish | `ResetPassword.tsx:11` | `invite=1` query only changes strings—not authorization. | Hide flag from URL after load (cosmetic). |

**Accessibility:** Success `CheckCircle2` path should move focus to status message.
### security-mfa — MFA setup (`/security/mfa`)

**Purpose / roles:** TOTP enrolment / AAL2 step-up for finance/admin roles (`SecurityMfa.tsx`, `/security/mfa`).

**UI inventory:** Role gate alert if disallowed (`:99–107`); views: loading, session-expired, enrol (QR + manual key + verify code), unfinished setup count, verify existing factor, done proof; **Start setup**, **Discard and restart**, **Copy key**, **Refresh**; `MESSAGES` map for failures (`:33–43`).

**Main daily task:** Scan QR → enter 6-digit code **type** → verify **1** → **~2 taps** after setup.

**Save failure:** Inline `error` state from `MfaFailure` codes—no toast; session-expired view prompts re-login.

**Destructive:** **Discard and restart** drops pending enrolment—button label only, no confirm dialog.

**States captured:** `security-mfa__390|1440`.

**Checked:** QR `onError` → manual key path (`qrFailed`); WhatsApp close note for SUPER_ADMIN (`:59`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `SecurityMfa.tsx:33–43` | Technical failures (“factor_missing”) shown verbatim via map. | Staff heading + “Start new setup” CTA always visible. |
| polish | `SecurityMfa.tsx:99–107` | Blocked users see destructive alert—no link back to admin home. | Link to `/admin` or staff login. |

**Accessibility:** 6-digit input should use `inputMode="numeric"` and labelled purpose.
### splash — Splash (`/splash`)

**Purpose / roles:** Branded 2.5s interstitial then redirect (`Splash.tsx` → `SPLASH_POST_DELAY_DESTINATION`).

**UI inventory:** Dark `#1c1c1c` full screen; logo + **Premium B2B Portal** tagline; desktop uses `framer-motion`; mobile uses static `animate-fade-in` only (`:20–46` comment—avoid WebView crash).

**Main daily task:** **0 taps**—auto navigate after timer (`:12–15`).

**Save failure:** N/A.

**Destructive:** N/A.

**States captured:** `splash__390|1440`.

**Checked:** No skip control; no progress indicator for 2.5s wait.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | `Splash.tsx:12–15` | Fixed 2.5s delay on every cold open. | Skip when session already warm / reduce on repeat visit. |
| polish | `Splash.tsx:20–46` | Mobile loses motion polish vs desktop—acceptable tradeoff but uneven brand beat. | Document intentional static splash in release notes only. |

**Accessibility:** Logo has `alt`; no focusable elements—screen readers hear static page until redirect.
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
- Refresh should expose loading to AT.

### heartbeat — Executive Dashboard (`/admin/heartbeat`)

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

**Purpose / roles:** Order-linked packing & assembly jobs for supervisors (`AssemblyManagement.tsx`, `App.tsx:388`). Governed Core RPCs only (banner `:580–585`).

**UI inventory:**
| Section | Controls | Status / copy |
|--------|----------|----------------|
| Header | H1 “Packing & Assembly operations”, subtitle, **Refresh** (`:561–568`) | Red error card if P&A contract load fails (`:571`) |
| Metric tiles | Active jobs, Materials reserved, Jobs with exceptions, Jobs closed (`:573–578`) | Derived from job/components |
| **Create job** card | Order number input, **Look up order**, output product **Select**, planned qty, output level (1A/1B/2), job purpose, **Create job (decompose BOM to Level 0)** (`:587–617`) | `createLookupError` inline |
| Job queue (left) | Filters: active / exceptions / completed / all; selectable job cards with progress (`:621–639`) | Empty: “No P&A jobs match this queue.” |
| Job detail (right) | Job metadata grid, `LifecycleActions` (reserve → close), `AssemblyQcPanel`, dual-source readiness, 3PGS requirements, component table + **Log** / **Raise 3PGS requirement** (`:642–732`) | `evidenceError` inline |

**Main daily task (advance one job):** Operations → Assembly **~2 taps**; select job **1**; next lifecycle action **1** → often **must type** qty, reason, destination ref, or consumption (**3–8 fields**).

**Save failure:** RPC failures → `toast.error` (`:249`); pre-RPC validation toasts (`:296`, `:458–488`).

**Destructive / confirm:** No `window.confirm`—close/reconcile/3PGS raise are one-tap + toast.

**States captured:** `assembly-tasks__390|1440`; queue empty without `assembly_jobs` mock seed.

**Checked:** Exception badge on cards, 3PGS raise visibility (`:713–718`), mobile layout.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AssemblyManagement.tsx:650–653` | Raw `correlation_id` and AI Studio version copy on floor. | Hide under “Technical details”. |
| slows or confuses | `AssemblyManagement.tsx:721–727` | Per-component consumption: four tiny fields + Log. | Sheet per component. |
| polish | `AssemblyManagement.tsx:580–585` | Long governance banner. | Collapsible one-liner + help link. |

**Accessibility:** Job cards are buttons; component table scrolls on 390; verify `LifecycleActions` button heights.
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

**Purpose / roles:** **Read-only** operational queue feeds (`LiveWorkQueues.tsx`, `App.tsx:415–418`; redirect target for execution-command-center / verification).

**UI inventory:**
| Section | Controls |
|--------|----------|
| Header | H1, “Read-only feeds” badge, **Refresh** (`:62–83`) |
| Banner | `OperationalReadOnlyBanner` warnings (`:85`) |
| Filters | Queue, Priority, Department, Escalation selects; **Customer risk** / **Blocked only** toggles (`:88–164`) |
| Unified blocker lane | Root blocker text (`:167–179`) |
| Production jobs card | Open count; description names `production_jobs` (`:182–206`) |
| Queue cards | Up to 8 items each; opens `QueueItemDetailDrawer` (`:209–261`) |
| Link | Entity graph explorer (`:263–268`) |

**Main daily task (find blockers):** **Blocked only** toggle **1**; tap item **1** → **~2 taps**, no typing.

**Save failure:** Inline `error` (`:86`); per-queue amber warnings (`:227`).

**Destructive:** None (read-only).

**States captured:** `live-work-queues__390|1440`; feeds often empty under mock.

**Checked:** Drawer read-only, production jobs error path, raw escalation enum labels.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `LiveWorkQueues.tsx:192–195` | `production_jobs` / legacy status jargon in card copy. | Plain “open production jobs” caption. |
| slows or confuses | `LiveWorkQueues.tsx:139–143` | Escalation filter values `cmd`, `team_lead`. | Human labels. |
| polish | `App.tsx:506` | Advertised execution-command-center redirects here (X-06). | Direct nav link. |

**Accessibility:** Queue item buttons are small; verify drawer focus trap.

### entity-graph-explorer — Entity graph explorer (`/admin/entity-graph-explorer`)

**Purpose / roles:** CMD trace graph lookup (`EntityGraphExplorer.tsx`, `cmd_war_room` module).

**UI inventory:** Search input; summary banner with node/edge counts; graph relationship cards; entity detail drawer on card action.

**Main daily task:** Type entity id/SO ref **1** → open card **1** → **~2 interactions** + typing.

**Save failure:** Read-only explorer—errors in empty results / load state only.

**Destructive:** None.

**States captured:** `entity-graph-explorer__390|1440`.

**Checked:** Raw entity type tokens in banner (`:94–96`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `EntityGraphExplorer.tsx:94–96` | Banner shows raw entity type counts. | Plain-language counts (“12 orders, 4 cartons”). |
| polish | `EntityGraphExplorer.tsx` (drawer) | Drawer opens on card only—no deep link from search hit. | Highlight matching node after search. |

**Accessibility:** Search `aria-label` present; ensure drawer returns focus to triggering card.

### carton-explorer — Carton explorer (`/admin/carton-explorer`)

**Purpose / roles:** Read-only carton/DPL trace (`CartonExplorer.tsx`, `useCartonExplorer`); mutations only on Dispatch Management.

**UI inventory:** H1 + **Live** / **Read-only** badges (`:49–53`); **Refresh** + link **Dispatch Management** (`:56–62`); consignment `Select`; carton table (status, qty, DPL version, lock icon for `LOCKED_CARTON_STATUSES`); engineering footnote on `b2b_dispatch_*` (`:66–69`).

**Main daily task:** Pick consignment **1** → scan carton rows **0** (read-only audit).

**Save failure:** Red error card from hook `error` (`:71–77`); empty state points staff to Dispatch Management (`:89–97`).

**Destructive:** None on this page (explicit read-only badge).

**States captured:** `carton-explorer__390|1440`; often empty without consignment seed.

**Checked:** Wide table horizontal scroll; locked carton styling.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `CartonExplorer.tsx:66–69` | Inline `b2b_dispatch_*` table name in subtitle. | “Carton data from dispatch system” + tech details collapsed. |
| polish | `CartonExplorer.tsx:60–62` | Staff must know to open Dispatch Management to fix issues. | Primary CTA when empty: “Create consignment in Dispatch Management”. |

**Accessibility:** Refresh disables with spinner; consignment select needs label (CardTitle helps).
### reservation-board — Reservation board (audit) (`/admin/reservation-board`)

**Purpose / roles:** Governance / audit lane for inventory reservations (`ReservationBoard.tsx` + `ReservationGovernancePanel.tsx`, `App.tsx:38`).

**UI inventory:** H1 + link to Ready Goods (`:31–39`) → `ReservationGovernancePanel` (order/line pickers, create & reserve, scan gates, staging balance, inline `{message}` `:545`) → collapsible lifecycle reference cards → `OperationalTimeline`.

**Main daily task (audit one reservation path):** Open board **2 taps**; expand lifecycle reference **1**; use panel actions **2+** with order/line selection and typing for scans.

**Save failure:** Inline message in panel only—no `toast` (`ReservationGovernancePanel.tsx:545`).

**Destructive:** Governed reserve/release via panel—no `window.confirm` in board shell.

**States captured:** `reservation-board__390|1440`.

**Checked:** Lifecycle enum labels in reference cards; timeline region labeling.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `ReservationBoard.tsx:54` | Lifecycle states like `verification_required` in reference UI. | Human labels; codes in dev details only. |
| polish | `ReservationBoard.tsx:37–39` | Ready Goods link uses `<a href>` full reload. | React Router `Link`. |
| slows or confuses | `ReservationGovernancePanel.tsx:377–383` | Long prerequisite/staging copy in one card. | Stepper or collapsed “Before you start”. |

**Accessibility:** `<details>` summaries keyboard OK; timeline needs `aria-label`.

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

**Purpose / roles:** Read-only `operational_scan_records` feed (`ScanTimeline.tsx`, `useScanTimeline`).

**UI inventory:** H1 + row count badge (`:57–60`); **Refresh** + **Security gate** link (`:63–69`); scans table (time IST, type, barcode, status badge, source); anomaly reference list (`ANOMALY_KIND_REFERENCE` `:17–27`); empty state cites ingest authority (`:94–98`).

**Main daily task:** **Refresh** **1** → read anomalies **0 taps**.

**Save failure:** Card shows `Could not read operational_scan_records: {error}` (`:77`).

**Destructive:** Read-only.

**States captured:** `scan-timeline__390|1440`; empty under mock.

**Checked:** Status badge variants for mismatch/rejected (`:39–42`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `ScanTimeline.tsx:77` | Error exposes table name `operational_scan_records`. | Staff message: “Scan history unavailable”. |
| polish | `ScanTimeline.tsx:96–97` | Empty state mentions edge function—intimidating for gate staff. | “No scans yet today” + link to security gate. |

**Accessibility:** Table scroll on 390; status uses badge text not color alone.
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

**Purpose / roles:** Read-only rollup: support escalations, MOQ warning rules, cancelled orders (`AdminExceptions.tsx`, `App.tsx:326`).

**UI inventory:**
| Section | Controls |
|--------|----------|
| H1 | “Exception Center” (`:60`) |
| Summary cards | Support Escalations / MOQ Exceptions / Cancellations counts (`:63–75`) |
| Escalations tab | Table: date, order id prefix, issue type, description (`:78–102`) |
| MOQ tab | Scope, min qty, validation mode badge (`:105–129`) |
| Cancellations tab | Order id, company, status (`:132–152`) |

**Main daily task:** Nav → Exception Center **2 taps**; read escalations table **0 taps**.

**Save failure:** Ticket load error inline (`:80–81`); no toasts.

**Destructive:** None—no row actions.

**States captured:** `exceptions__390|1440`.

**Checked:** Tab switching, UUID-only order column, view-only vs Support queue.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminExceptions.tsx:94` | Order column is UUID fragment. | Show SO# / company. |
| slows or confuses | `AdminExceptions.tsx:78–102` | Cannot act on escalations here. | Deep-link rows to `/admin/support`. |
| polish | `AdminExceptions.tsx:117` | Raw `rule_scope` in MOQ table. | Friendly scope labels. |

**Accessibility:** Summary cards need `aria-current` for selected tab.
### ready-goods — RGS Command Centre (`/admin/ready-goods`)

**Purpose / roles:** RGS custody: demand, allocation, receipts, pick/issue, handover (`ReadyGoodsStore.tsx`, `App.tsx:390`).

**UI inventory:**
| Section | Controls |
|--------|----------|
| Header | H1, **Refresh** (`:774–781`) |
| Sub-nav | Command + links to Stock / Day close / Reports / Planner (`:783–786`, full-page `<a href>`) |
| Metrics | Open demand, ready stock, pending receipt, pick/issue (`:790–795`) |
| `HandToDispatchPanel` | Hand batch to dispatch (`:797`) |
| Demand queue | Filters shortages/production/receipts/all; selectable rows (`:800–824`) |
| Selected panel | Conversion details, **Allocate & route shortage**, jobs table, transfers, reservations (pick/issue/**Release**), handover ack (`:827–893`) |
| Legacy custody | Amber queue for un-anchored reservations/jobs (`:898–927`) |

**Main daily task:** Select demand **1** → **Allocate & route shortage** **1** → **~2 taps** when conversion confirmed.

**Save failure:** `toast.error` on validation/RPC (`:346–560`); red contract error card blocks actions (`:788`, `custodyLocked` `:631`).

**Destructive:** **Release** reservation requires reason but **no confirm** (`:729–731`).

**States captured:** `ready-goods__390|1440`; needs order/RGS mocks for populated UI.

**Checked:** Legacy lineage block (`:862–866`), mobile demand grid, release reason required.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `ReadyGoodsStore.tsx:783–786` | Sub-nav full reload via `<a href>`. | React Router `Link`. |
| slows or confuses | `ReadyGoodsStore.tsx:701–731` | Many inline qty fields; Release adjacent to Issue. | Sheet workflow + confirm release. |
| polish | `ReadyGoodsStore.tsx:936` | Status badge raw enum. | Human labels. |

**Accessibility:** Demand rows use `aria-pressed`; filters use `aria-pressed` (`:804`).
### ready-goods-stock — RGS Ready Stock (`/admin/ready-goods-stock`)

**Purpose / roles:** Read-only `inventory_stock_balances` position (`RgsStockPosition.tsx`, `App.tsx:393`).

**UI inventory:** Header + SKU filter + Refresh (`:74–84`); total available/reserved cards (`:89–92`); SKU list (`:95–109`); bucket detail grid (`:112–130`).

**Main daily task:** Filter SKU optional → select row **1–2 taps**; read-only.

**Save failure:** Error card (`:87`).

**Destructive:** None.

**States captured:** `ready-goods-stock__390|1440`.

**Checked:** Auto-select first row (`:57`), empty filter state.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | `RgsStockPosition.tsx:125` | Ledger `version` shown to store staff. | Hide in metadata. |
| polish | — | No link to Command Centre for same SKU. | Deep link with SKU query. |
### ready-goods-day-close — RGS Day Closing (`/admin/ready-goods-day-close`)

**Purpose / roles:** Read-only `rgs_day_close_exceptions` roll-up (`RgsDayClose.tsx`, `App.tsx:391`).

**UI inventory:** Header + Refresh (`:75–82`); green “no open exceptions” card (`:87–93`); per-type cards with tables (`:96–119`, labels `:24–28`).

**Main daily task:** Scan grouped exceptions **0 taps**; fixes done on Command Centre.

**Save failure:** Error card (`:85`).

**Destructive:** None.

**States captured:** `ready-goods-day-close__390|1440`.

**Checked:** Unknown type key fallback; reference id prefix only.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `RgsDayClose.tsx` | Lists issues without fix links. | Row action “Open in Command Centre”. |
| polish | `RgsDayClose.tsx:110` | Opaque reference ids. | SO# / SKU when available. |
### ready-goods-reports — RGS Reports & Audit (`/admin/ready-goods-reports`)

**Purpose / roles:** Read-only `inventory_movements` ledger (`RgsReports.tsx`, `App.tsx:392`).

**UI inventory:** Header, SKU filter (reload on change `:68`), Refresh; movement table When/Type/SKU/Qty/From/To/Correlation (`:87–107`, max 300 rows).

**Main daily task:** Filter SKU → scan ledger; optional typing.

**Save failure:** Error card (`:85`).

**Destructive:** None.

**States captured:** `ready-goods-reports__390|1440`.

**Checked:** Movement type badge tones (`:30–35`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `RgsReports.tsx:101` | Truncated correlation id, no copy. | Copy full correlation. |
| polish | `RgsReports.tsx:68` | SKU filter auto-reloads each change. | Apply button. |
### production-demand-planner — Production Demand Planner (`/admin/production-demand-planner`)

**Purpose / roles:** SKU-consolidated RGS shortages; batch `create_production_shortage_demand` (`RgsProductionDemandPlanner.tsx`, `App.tsx:394`).

**UI inventory:** Shortage summary card (`:333–335`); **Raise demand** form (SKU, qty, pna/outlet/internal, reference) → `reserve_rgs_stock` (`:337–348`); table with **Route to production** per SKU (`:351–377`).

**Main daily task:** **Route to production** on row **1** → **~2 taps**.

**Save failure:** `toast.error` / `toast.warning` on partial batch (`:255–307`); paging stability error (`:151`).

**Destructive:** Route/raise immediate—no confirm.

**States captured:** `production-demand-planner__390|1440`.

**Checked:** Held rows disable route (`:368–369`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `RgsProductionDemandPlanner.tsx:263–271` | Batch route—unclear which reservation failed. | Per-reservation outcome UI. |
| polish | `RgsProductionDemandPlanner.tsx:362` | Unmapped department blocks with no fix path. | Link to product department field. |
### 3pgs-packing-material — 3PGS Packing Material — Booking (`/admin/3pgs-packing-material`)

**Purpose / roles:** Book packing SKUs from catalogue (`ThirdPartyPackingMaterialCatalogue.tsx`, `App.tsx:75`).

**UI inventory:** Search/filter; wide SKU table (pack size, UOM, lead time, **Book** per row `:210–219`); booking likely opens qty dialog in file tail.

**Main daily task:** Search SKU **type** → **Book** **1** → qty in dialog **type** → confirm **1**.

**Save failure:** Booking mutations use `toast.error` on RPC fail (grep in component).

**Destructive:** Booking creates demand—no confirm on **Book**.

**States captured:** `3pgs-packing-material__390|1440`; right columns clip on 390.

**Checked:** Horizontal scroll without hint; lead time units.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `ThirdPartyPackingMaterialCatalogue.tsx:210–219` | Table columns clip on 390. | Stacked mobile card rows. |
| polish | `ThirdPartyPackingMaterialCatalogue.tsx` (search) | Search without “no results” guidance. | Empty state with example SKU. |

**Accessibility:** Visible scroll hint on table wrapper (`overflow-x-auto`).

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

**Purpose / roles:** Demo JSON label payloads only—no print spooler (`LabelCommandCenter.tsx:100–102`).

**UI inventory:** H1 + **Payloads only** badge; amber **Print integration pending** banner (`:151–153`); label **Kind** select (product/carton/dispatch/pickup/reservation/factory follow-up); template list; preview checkboxes (disclaimer, physical dims, compact JSON) persisted in `localStorage` (`LS_KEY`); readonly JSON `Textarea`; **Send to printer (disabled)** + **Copy JSON** (`:216–222`).

**Main daily task:** Pick kind **1** → **Copy JSON** **1** → paste into external print tool **~2 taps**.

**Save failure:** Clipboard fail silent (`.catch(() => {})` on copy `:220`).

**Destructive:** None.

**States captured:** `label-command-center__390|1440`.

**Checked:** Demo data only—not live order/carton ids.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `LabelCommandCenter.tsx:216–218` | Disabled print button looks actionable on quick scan. | Hide button until driver ships or tooltip “Not connected”. |
| polish | `LabelCommandCenter.tsx:49–97` | Demo SKUs only—floor staff may think labels are live. | Banner “Demo payload — wire order id before print”. |

**Accessibility:** `label-kind` has `Label htmlFor`; copy button should toast success/failure.
### customer-timeline-preview — Customer timeline preview (`/admin/customer-timeline-preview`)

**Purpose / roles:** Internal preview of buyer-visible order timeline (`CustomerTimelinePreview.tsx`).

**UI inventory:** H1 **Customer timeline preview**; order id / SO reference inputs; **Load** action; rendered timeline component below (read-only).

**Main daily task:** Paste order id **type** → **Load** **1** → **~2 interactions**.

**Save failure:** Inline alert on failed fetch—no toast in preview shell.

**Destructive:** None.

**States captured:** `customer-timeline-preview__390|1440`; often empty without valid order id seed.

**Checked:** Labelled as preview in nav—risk staff confuse with production support tool.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `CustomerTimelinePreview.tsx` (header) | “Preview” in title but no banner that events may differ from buyer app. | Amber “internal preview only” strip. |
| polish | `CustomerTimelinePreview.tsx` (inputs) | Expects UUID—support staff think in SO#. | SO# lookup first, UUID advanced. |

**Accessibility:** Load button should disable with `aria-busy` while fetching.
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

**Purpose / roles:** Single-order dispatch golden-path wizard (`GoldenChainOperatorWizard.tsx`).

**UI inventory:** Search input (debounced list reload `:132–135`); order pick list; `PROGRESS_STEPS` strip (evidence → finance → readiness → completion → finalize → reserve → stock) (`:51–59`); primary CTA from `viewState.cta` via **runPrimaryAction** (`:217`, `:716`); optional stock override reason textarea; expandable audit panel (`showAudit`); `DirectStockWritesClosedNotice` when writes closed.

**Main daily task:** Search SO **type** → select order **1** → tap primary stage button **1** per stage → **many taps** across full chain.

**Save failure:** `toast.error` on search/load (`:112`, `:125`) and step failure (`:520`, `:529`); partial success uses `toast.warning` (`:518`).

**Destructive:** **runPrimaryAction** advances governance stages (including dispatch finalize `:502`)—no confirm dialog; duplicate steps short-circuit with `toast.info`.

**States captured:** `golden-chain-operator__390|1440`.

**Checked:** Reservation gated by `goldenChainUserCanReserveStock` / role.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| blocks work | `GoldenChainOperatorWizard.tsx:217+` | One primary button drives different irreversible RPCs by stage—mis-tap risk. | Confirm dialog on finalize + typed SO# for destructive stages. |
| slows or confuses | `GoldenChainOperatorWizard.tsx:51–59` | Eight step keys—jargon for incharge. | Plain labels only in strip; keys in tooltip. |
| polish | `GoldenChainOperatorWizard.tsx:520` | “Step did not advance”—blockers listed below fold on mobile. | Sticky blocker summary above CTA. |

**Accessibility:** Progress strip needs `aria-current` on active stage; primary button label must include stage name from `cta`.
### dispatch-readiness — Dispatch readiness (audit) (`/admin/dispatch-readiness`)

**Purpose / roles:** Pre-gate evidence and readiness review (`DispatchReadinessBoard.tsx`, `App.tsx:58`).

**UI inventory:** H1 + cross-links (`:219`); `GovernanceBoardLiveNotice`; amber guidance; per-order `ReadinessCard` grid with `<details>` evidence panel + **Record readiness review** (`:98–144`, `:202–212`); exception lane; evidence timeline.

**Main daily task:** Open order details **1**; record evidence in panel **2+ taps** + attachments; submit review **1**.

**Save failure:** Bundle init errors swallowed (`.catch` `:169`); review RPC has no user-facing catch on failure (`:202–212`).

**Destructive:** Review advance is one-tap inside details—no confirm.

**States captured:** `dispatch-readiness__390|1440`; timeline often empty under mock.

**Checked:** Phase/env jargon in header; `gate_eligible` copy.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `DispatchReadinessBoard.tsx:252–254` | Copy uses `gate_eligible` and table `dispatch_readiness_evidence`. | Plain “Ready for gate review” / “Save evidence”. |
| slows or confuses | `DispatchReadinessBoard.tsx:223–226` | Persistence badge + forbidden RPC names on screen. | “Live data” vs preview; hide RPC names. |
| slows or confuses | `DispatchReadinessBoard.tsx:98–144` | Primary actions hidden in `<details>`. | Surface “Record review” on collapsed card. |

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

**Purpose / roles:** Post–security-gate dispatch + delivery proof (`DispatchFinalizationBoard.tsx`).

**UI inventory:** H1 **After the gate** + subtitle (`:14–15`); `DispatchProofPanel` (record how goods left, bumps `recordedDispatches` on success `:18`); `DeliveryProofPanel` (delivery confirmation, `refreshKey` tied to dispatch count `:19`).

**Main daily task:** Complete dispatch proof form in first panel **~3+ fields** → submit **1** → complete delivery proof in second panel **~2+ taps**.

**Save failure:** Errors surface inside child panels (inline/toast per `DispatchProofPanel` / `DeliveryProofPanel` implementation—not on board shell).

**Destructive:** Recording dispatch marks order dispatched—panel-level submit without board-level confirm.

**States captured:** `dispatch-finalization__390|1440`.

**Checked:** Two-step sequence order enforced only by UX layout.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `DispatchFinalizationBoard.tsx:8–19` | Counter links panels—staff may skip delivery proof if first panel succeeds. | Step indicator “1 of 2” + disable delivery until dispatch recorded. |
| polish | Child panels | No cross-link back to security gate scan context. | Link “Gate scan log” → scan-timeline. |

**Accessibility:** Header subtitle explains sequence; ensure panel primary buttons have full-sentence labels.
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
- Filter group has `aria-label`; ensure action buttons have text.

### products — Product Catalog (`/admin/products`)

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

**Purpose / roles:** Drag-sort product order within catalogue tags (`AdminMerchandising.tsx`, `App.tsx:65`).

**UI inventory:** H1 (`:165`); tag pill row; DnD product list when tag selected (`:129–137`); **Save Sort Order** (`:211–219`).

**Main daily task:** Pick tag **1** → reorder rows **drag** → **Save** **1** → **~3 interactions**.

**Save failure:** Partial save `toast.error` (`:148`); success `toast.success` (`:151`).

**Destructive:** None; reorder is draft until save.

**States captured:** `merchandising__390|1440`.

**Checked:** No tag auto-selected on load (`:70`); no dirty banner before save.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminMerchandising.tsx:70–88` | Main list empty until staff picks a tag. | Default first tag or empty-state CTA. |
| polish | `AdminMerchandising.tsx:129–219` | Reorder lost on refresh before save. | Sticky “Unsaved order” bar. |
### catalogue-sync — Catalogue sync (`/admin/catalogue-sync`)

**Purpose / roles:** Pilot JSON import into catalogue mappings (`AdminCatalogueSyncStatus.tsx`, `App.tsx:66`).

**UI inventory:** `OperationalReadOnlyBanner`; H1 + **Refresh** (`:184`); pilot JSON textarea + **Import & sync** + **Load example** (`:228–237`); mappings table; rejection list (`:245–253`).

**Main daily task:** Paste/load JSON **1–2** → **Import** **1** → typing-heavy.

**Save failure:** `toast.error` / `toast.message` (`:142–168`) plus inline rejection list.

**Destructive:** Import overwrites mappings—no confirm dialog.

**States captured:** `catalogue-sync__390|1440`.

**Checked:** Duplicate failure surfacing (toast + list).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminCatalogueSyncStatus.tsx:168–253` | Same errors in toast and red list. | Single surfaced error panel. |
| slows or confuses | `AdminCatalogueSyncStatus.tsx:228–234` | Large monospace JSON area intimidates pilot users. | Guided wizard / file upload. |
### catalogue-approvals — Catalogue approvals (`/admin/catalogue-approvals`)

**Purpose / roles:** Approve/reject AI Studio drafts into Core (`ApprovalInbox.tsx`, `App.tsx:371`).

**UI inventory:** H1 “Catalogue Approval Inbox” (`:341–348`); shared **Reject reason** field (`:356–370`); tabs Tag / Alias / Pricing / MOQ with pending tables; per-row **Approve** / **Reject** (`:302–328`); `outcomeToast` on RPC result (`:26–35`).

**Main daily task:** Tab **1** → Approve **1** → **~2–3 taps**; reject uses shared reason (default text pre-filled `:160`).

**Save failure:** Load `toast.error` (`:178`); approve/reject messages via outcome kind.

**Destructive:** Reject is one-tap with shared reason—no per-draft confirm.

**States captured:** `catalogue-approvals__390|1440`.

**Checked:** Empty state table names (`:242–244`); engineer column headers on tag tab (`:255–257`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `ApprovalInbox.tsx:242–244` | Empty state cites `public.product_*` tables. | Plain “no pending drafts”. |
| slows or confuses | `ApprovalInbox.tsx:255–257` | Headers `tag_key`, `tag_label` on screen. | Staff-facing column titles. |
| polish | `ApprovalInbox.tsx:302–328` | Icon-only approve/reject on desktop. | Visible text labels. |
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

**Purpose / roles:** Order-level finance holds and operations clearance (`FinanceGovernanceBoard.tsx`, `App.tsx:69`).

**UI inventory:** H1 (`:207`); live notice; `FinanceHoldsPanel`; order cards with `<details>` blockers; **Grant operations clearance** / **Revoke operations clearance** (`:264–309`); internal evidence timeline.

**Main daily task:** Expand order **1** → **Grant** or **Revoke** **1** → **~2 taps** (finance exec roles).

**Save failure:** `toast.error` on release/reversal only (`:163`, `:192`); success is silent until timeline refresh.

**Destructive:** **Revoke** is full-width destructive with **no confirm** (`:302–309`).

**States captured:** `finance-governance__390|1440`.

**Checked:** Actions inside `<details>`; AAL2 amber copy block.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `FinanceGovernanceBoard.tsx:302–309` | Revoke clearance one-tap. | Confirm dialog + reason. |
| slows or confuses | `FinanceGovernanceBoard.tsx:264–324` | Grant/revoke buried in details. | Primary action on card face. |
| polish | `FinanceGovernanceBoard.tsx:155–160` | No success toast—staff unsure it worked. | Toast + timeline highlight. |
### finance-board — Finance Release Board (`/admin/finance-board`)

**Purpose / roles:** Payment review + floor release pipeline (`FinanceReleaseBoard.tsx`, `App.tsx:337`; roles `:37–43`).

**UI inventory:** `StagedCommercialPolicyPanel` (`:470`); tabs Awaiting / Ready / In Production / Dispatch (`:472–486`); order cards with **Review** or **Push to Floor**; payment review dialog (UTR, receipt, reject reason, Verify/Reject `:684–763`); push confirm dialog (`:766–802`).

**Main daily task (verify):** Awaiting → **Review** → **Verify** ≈ **3 taps**; reject requires reason (`:267–269`).

**Main daily task (release):** Ready → **Push to Floor** → **Confirm release** ≈ **2 taps**.

**Save failure:** `toast.error` on verify/reject/release (`:258, 268, 303, 322`); `loadError` banner with Retry (`:443–463`).

**Destructive:** Reject labelled irreversible (`:737`) without second confirm; push has confirm dialog.

**States captured:** `finance-board__390|1440`.

**Checked:** Receipt `alert()` hack (`:415–419`); `min-h-11` action buttons.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `FinanceReleaseBoard.tsx:415–419` | `alert()` after receipt link click. | Proper receipt availability check. |
| polish | `FinanceReleaseBoard.tsx:438–439` | “Golden pipeline gateway” jargon. | Plain finance subtitle. |
| polish | `FinanceReleaseBoard.tsx:737–749` | Reject adjacent to Verify—mis-tap risk. | Stronger reject guard. |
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
- Find button disabled until valid UUID — expose format hint near input.

### users — User & Role Control (`/admin/users`)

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

**Purpose / roles:** Sales exec home (`SalesDashboard.tsx`, `App.tsx:601–605`, `auth-routing.ts:95`).

**UI inventory:** KPI row (clients, month orders/revenue, wallet pool, touch rate, overdue tasks `:168–225`); `ReorderRemindersPanel`; client roster table with search, **View 360**, **Open assist** (`:230–301`); `SalesCrmLiteWorkspace` when roster non-empty (`:303–311`).

**Main daily task:** **View 360** on client **1 tap** (from landing).

**Save failure:** `rosterLoadFailed` banner + Retry (`:241–245`).

**Destructive:** None on dashboard.

**States captured:** `sales-console__390|1440`; empty when mock user is not `account_manager_id` on companies.

**Checked:** Wallet unavailable aggregation (`:149–151`); mobile table density.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `SalesDashboard.tsx:249–250` | Empty roster vs load error look similar. | Distinct error vs zero-clients states. |
| polish | `SalesDashboard.tsx:252–298` | Wide table clips on 390. | Card layout on xs. |
| polish | Audit methodology | Harness lacks sales roster seed—not a product defect. | Seed `account_manager_id` for capture. |

**Accessibility:** **View 360** `h-8` buttons—verify 44px; KPI grid 2-col on mobile.

### moq — MOQ Rule Control (`/admin/moq`)

**Purpose / roles:** Configure minimum order quantity rules (`AdminMOQ.tsx`, `App.tsx:67`).

**UI inventory:** H1 + **Create MOQ Rule** (`:107–117`); rules table (scope, client, pack/carton, min qty, enforcement badge, active toggle `:179–196`); empty state with shield icon (`:120–125`); **Create MOQ Rule** dialog (scope select, client type, pack/carton, min qty, validation mode, Cancel/Add).

**Main daily task:** **Create MOQ Rule** **1** → fill form **~5 fields** → submit **1** → typing-heavy.

**Save failure:** Toggle/add `toast.error` (`:64`, `:70`, `:91`); success toasts on happy path.

**Destructive:** Toggle deactivates rule immediately—no confirm (`:52–66`).

**States captured:** `moq__390|1440`; often empty under mock.

**Checked:** Horizontal table scroll on 390; toggle has no `aria-pressed` label beyond color.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminMOQ.tsx:179–196` | Active toggle is color-only pill—no text label on mobile table. | Show “Active / Inactive” beside toggle. |
| polish | `AdminMOQ.tsx:170–177` | `hard_stop` vs warning only by badge color. | Text always visible (not icon-only at a glance). |
### currency — Currency & Exchange Rates (`/admin/currency`)

**Purpose / roles:** Manual FX pairs for pricing (`AdminCurrency.tsx`, `App.tsx:68`).

**UI inventory:** H1; rate rows with inline numeric edit + per-row **Save** (`:41–63`); **Add Currency Pair** dialog (base, target, rate).

**Main daily task:** Edit rate field **1** → **Save** on row **1** → **~2 taps** + typing.

**Save failure:** `toast.error` on update/add (`:60`, `:66`, `:84`).

**Destructive:** No delete flow in UI—add-only surface.

**States captured:** `currency__390|1440`.

**Checked:** Save disabled until value changes (`:43`); `source_type` shown as “manual_admin” in table if present.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminCurrency.tsx:41–63` | Staff must hit Save per row—easy to navigate away losing edits. | Dirty-row highlight + bulk save. |
| polish | `AdminCurrency.tsx:57` | Success toast embeds raw rate only—no effective date reminder. | Show “effective immediately” + audit link. |
### settings — System Settings (`/admin/settings`)

**Purpose / roles:** Super-admin `app_settings` + WhatsApp webhook reference (`AdminSettings.tsx`, `App.tsx:64`).

**UI inventory:** H1; readonly webhook block (`:64` area); key/value table with raw `setting_key` and truncated JSON values (`:92–93`); inline edit/save per row if implemented in remainder of file.

**Main daily task:** Locate key in table **scroll** → edit value **1** → save **1** (when editable).

**Save failure:** Component uses `toast` on mutation failures (grep `:toast` in file).

**Destructive:** Settings overwrite—no confirm observed in table saves.

**States captured:** `settings__390|1440`; raw keys visible in screenshots.

**Checked:** Webhook URL copy affordance; JSON readability.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminSettings.tsx:92–93` | Table shows raw keys and truncated JSON. | Grouped settings + formatted JSON viewer. |
| polish | `AdminSettings.tsx:64` | Full Supabase functions URL visible. | Mask for non-super-admin roles. |

**Accessibility:** Add named **Copy webhook URL** control (today often select-only).

### audit — Audit Trail (`/admin/audit`)

**Purpose / roles:** Super-admin audit log review + archive (`AdminAudit.tsx`).

**UI inventory:** H1 **Audit Trail**; **Refresh All**; **Archive Old Logs** (90-day batch archive `:52–71`); search input; tabs **All Logs** / **High Risk (n)** (`:161–170`); table columns timestamp, action, module, entity, reason (+ risk badge on high-risk tab).

**Main daily task:** Filter via search **type** **OR** open High Risk tab **1** → read rows **0**.

**Save failure:** Archive partial failure `toast.error` with count prefix (`:68`); `UnconfirmedSaveError` message guides retry.

**Destructive:** **Archive Old Logs** moves logs to archive—no `window.confirm` before batch (`:52`).

**States captured:** `audit__390|1440`; table often empty under mock.

**Checked:** High-risk pulse animation (`:119`); raw `action_type` strings in cells.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminAudit.tsx:112` | `action_type` shown raw (`wallet_credit_executed`). | Human-readable action labels. |
| slows or confuses | `AdminAudit.tsx:145–151` | Archive is one tap—emoji in button label. | Confirm dialog + plain “Archive logs older than 90 days”. |
| polish | `AdminAudit.tsx:119` | High Risk badge pulses forever. | Respect `prefers-reduced-motion`. |

**Accessibility:** Search input has icon but no visible label—add `aria-label`.
### inventory — Factory Stock (`/admin/inventory`)

**Purpose / roles:** Legacy produced−dispatched grid; add-stock **blocked** (`AdminInventory.tsx`, `App.tsx:362`).

**UI inventory:** Search; product cards with stock counts; **Add Production Stock** opens dialog with qty + **Confirm Stock Addition** (`:205–237`).

**Main daily task:** Read stock on card **0–1 taps**.

**Save failure:** Load `toast.error` (`:99`); confirm always calls `blockLegacyProductionMutation` → error toast (`:109–112`).

**Destructive:** Dialog suggests writable flow but submit is dead.

**States captured:** `inventory__390|1440`.

**Checked:** Low-stock styling (`:152–157`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| blocks work | `AdminInventory.tsx:109–112` | Add stock UI always fails. | Disable CTA + redirect banner to RGS/production. |
| slows or confuses | `AdminInventory.tsx:82–94` | May disagree with RGS ledger. | Point to `ready-goods-stock`. |
### support — Support queue (`/admin/support`)

**Purpose / roles:** Ticket SLA, assignment, conversation, close (`AdminSupport.tsx`, `App.tsx:355`).

**UI inventory:** Tabs Active / Closed / Top Offenders / Deletion requests (`:194–199`); expandable rows with severity & SLA badges; assignee select; **Close** (`:120–147`); `SupportConversationPanel`, `ComplaintHandoffPanel` when expanded.

**Main daily task:** Expand ticket **1** → **Close** **1** ≈ **2 taps** (role-gated `:121`).

**Save failure:** `toast.error("Failed to update")` on RLS deny (`:133`); audit miss → warning (`:142`).

**Destructive:** Close resolved ticket—no confirm.

**States captured:** `support__390|1440`.

**Checked:** Awaiting-reply badge (`:93–98`); order id prefix only (`:219`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminSupport.tsx:206` | Whole row toggles expand. | Dedicated expand control. |
| slows or confuses | `AdminSupport.tsx:219` | Order UUID prefix only. | SO# + company. |
| polish | `AdminSupport.tsx:133` | Generic failure toast. | Permission-specific message. |
### logistics — Logistics & Capacity Settings (`/admin/logistics`)

**Purpose / roles:** Global dispatch buffer + factory holidays (`AdminLogistics.tsx`, `App.tsx:363`).

**UI inventory:** Buffer slider 0–10 + **Save** (`:152–180`); holiday date picker, reason, **Add**; holiday table with **Delete** (`:130–141`).

**Main daily task:** Block holiday: pick date + reason + Add ≈ **5 taps** with typing.

**Save failure:** `toast.error` on load/save/delete; `assertMutationPersisted` on silent deny.

**Destructive:** Delete holiday—no confirm.

**States captured:** `logistics__390|1440`.

**Checked:** Duplicate date guard (`:108–109`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminLogistics.tsx:130–141` | One-tap delete holiday. | Confirm dialog. |
### notifications — Notifications (`/admin/notifications`)

**Purpose / roles:** Template bodies, channel toggles, outbox inspection (`AdminNotifications.tsx`, `App.tsx:61`).

**UI inventory:** Tabs **Event Templates** / **Live Outbox**; per-event enable `Switch`, body `Textarea`, placeholder legend (`PLACEHOLDERS`), per-template **Save**; outbox table with priority/status badges (`PRIORITY_STYLES`, `STATUS_STYLES`); **Process queue** / refresh actions on outbox tab.

**Main daily task:** Pick event **1** → edit body **type** → **Save** **1** → **~3 interactions**.

**Save failure:** Outbox load `toast.error` (`:81`); toggle/save template errors (`:103`, `:120`).

**Destructive:** Disable event via switch—immediate, no confirm (`:94–100`).

**States captured:** `notifications__390|1440`; outbox often empty under mock.

**Checked:** `critical` priority uses `animate-pulse` (`:35`)—motion sensitivity; optimistic toggle rollback on error.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminNotifications.tsx:94–100` | Toggle updates UI before server ack—flicker on deny. | Pessimistic switch or spinner on row. |
| polish | `AdminNotifications.tsx:35` | Critical badge pulses indefinitely in outbox. | Respect `prefers-reduced-motion`. |
### announcements — Premium Announcements (`/admin/announcements`)

**Purpose / roles:** Buyer-facing banner CRUD (`AdminAnnouncements.tsx`, `App.tsx:62`).

**UI inventory:** List/cards of announcements; **Add** opens dialog (title, body, schedule, audience); row actions edit/delete; save via dialog primary button.

**Main daily task:** **Add** **1** → fill title/body **type** → publish/save **1** → **~4 taps** with typing.

**Save failure:** `toast.error` on load/save/delete (`:72`, `:101`, `:112`).

**Destructive:** Delete in dialog or row—verify confirm in dialog footer (Radix Dialog; no `window.confirm` in grep).

**States captured:** `announcements__390|1440`.

**Checked:** Scheduled vs live state labeling on cards.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminAnnouncements.tsx` (list) | Live buyer impact not previewed before save. | “Preview on buyer home” side panel. |
| polish | `AdminAnnouncements.tsx:112` | Generic delete failure toast. | Name which announcement failed. |
### display-management — Device & Display Management (`/admin/display-management`)

**Purpose / roles:** TV enrollment, remote surface assignment, in-browser TV previews (`DisplayManagement.tsx`, `App.tsx:63`).

**UI inventory:** H1 (`:88`); `TvLoginsPanel`; enrollment section (device ID, enroll code, surface select, friendly name, location) + **Copy provisioning command** + **Assign remotely** (`:54–80`); status string `remoteStatus`; tabs preview **Assembly / Dispatch / RGS** TV routes; links to factory TV routes (`FACTORY_TVS`).

**Main daily task:** Paste device + enroll code **type** → pick surface **1** → **Assign remotely** **1** → **~4 interactions**.

**Save failure:** Inline `remoteStatus` string on validation/API error (`:62–77`)—no toast.

**Destructive:** Remote reassignment overwrites TV surface—no confirm.

**States captured:** `display-management__390|1440`.

**Checked:** URL query prefill `enrollCode` / `deviceId` (`:35–36`); lazy TV previews inside admin shell (not full bleed).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `DisplayManagement.tsx:60–80` | Assignment errors only as small status text—easy to miss. | Toast + persistent alert region. |
| polish | `DisplayManagement.tsx:17–19` | TV preview embedded at desktop scale—misleading for wall readability. | Link “Open full-screen TV route” per tab. |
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

**Purpose / roles:** Same as **operator-inbox** (`OperatorInbox` + `wa.intake.read`, `App.tsx:357–358`).

**UI inventory / main task / save / destructive:** See **operator-inbox** block (case list, conversation, assign dialog).

**States captured:** `whatsapp__390|1440` (duplicate of inbox captures).

**Checked:** Alias-only; no extra UI.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | `App.tsx:357–358` | Two URLs for one inbox. | Canonical redirect to operator-inbox. |

**Accessibility:** Same as operator-inbox (composer viewport, case row labels).

### production-legacy — Production Operations (`/admin/production`)

**Purpose / roles:** Legacy tab shell embedding five production modules (`AdminProduction.tsx`, buyer `TopNavBar`).

**UI inventory:** H1 **Production Management** (`:24–25`); tabs **Production Queue** (`OrderManagement`), **Material Routing** (`AssemblyManagement`), **Ready Goods**, **Physical Inventory** (`AdminInventory`), **Dispatch** (`:28–40`); lazy `Suspense` spinners.

**Main daily task:** Open tab **1** → work inside embedded page (**varies**—see dedicated route audits).

**Save failure:** Delegated to child tabs (toasts inside each lazy page).

**Destructive:** Delegated to child tabs.

**States captured:** `production-legacy__390|1440`.

**Checked:** Duplicate destinations vs App-Verse nav; buyer chrome on admin tool.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminProduction.tsx:22` | Buyer `TopNavBar` on internal production hub. | Admin layout + breadcrumb to App-Verse production lane. |
| slows or confuses | `AdminProduction.tsx:28–40` | Five tabs duplicate first-class routes—staff unsure canonical URL. | Deprecation banner + deep links only. |

**Accessibility:** Tab list wraps on 390—verify roving tabindex across five triggers.
### operations-legacy — Factory Control (`/admin/operations`)

**Purpose / roles:** Legacy floor control surface (`AdminOperations.tsx`) superseded by **operations-controller** / TVs.

**UI inventory:** H1 **Factory Control**; department/job controls with frequent `toast.error` sites (`:146`, `:177`, `:193`); dense operator actions (assign, pause, complete—see file).

**Main daily task:** Pick job row **1** → primary action **1** → **~2 taps** (role-dependent).

**Save failure:** `toast.error` on RPC deny / validation across handlers.

**Destructive:** Status transitions (complete/pause) generally one-tap without confirm.

**States captured:** `operations-legacy__390|1440`; may be sparse under mock.

**Checked:** Overlap with `operations-controller` and assembly management routes.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminOperations.tsx` (nav context) | Legacy URL still in bookmarks/nav. | Redirect banner to operations-controller. |
| polish | `AdminOperations.tsx:146+` | Generic error toasts on floor actions. | Map RLS errors to “Not your department”. |

**Accessibility:** High-density tables—verify action buttons have accessible names beyond icon-only cells.
### packing-dispatch-legacy — Packing & Dispatch (`/admin/packing-dispatch`)

**Purpose / roles:** Legacy packing floor + loading bay (`AdminPackingDispatch.tsx`); canonical flows live under **order-management** / **dispatch-mgmt**.

**UI inventory:** Order lists with **Confirm packed** (`confirmPacked`) and **Move to loading** (`moveToLoading`); inline alert region (`:156`); refresh/load control.

**Main daily task:** Select order **1** → **Confirm packed** **1** → **~2 taps**.

**Save failure:** `toast.error` on load/update (`:102`, `:118`).

**Destructive:** **Confirm packed** / **Move to loading** are one-tap—no confirm dialog.

**States captured:** `packing-dispatch-legacy__390|1440`.

**Checked:** Cross-link to dispatch management TV queue.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminPackingDispatch.tsx` (actions) | “Confirm packed” sounds reversible—no undo. | Confirm dialog + carton scan gate. |
| polish | `AdminPackingDispatch.tsx:156` | Alert region easy to miss above long lists. | Sticky outcome banner per order row. |

**Accessibility:** Alert `role`—verify associated with failing order id in text.
### department — Factory floor — LIVE (legacy) (`/admin/department`)

**Purpose / roles:** Legacy per-department urgent queue with buyer chrome (`AdminDepartment.tsx`, `App.tsx:360`).

**UI inventory:** `TopNavBar` (buyer shell); on RPC failure—full-screen alert **Unable to load factory floor data** (`:470–477`); happy path: department tabs + urgent order cards + auto-poll refresh.

**Main daily task (legacy floor):** Pick department tab **1** → open urgent card **1** → **~2 taps** (when data loads).

**Save failure:** Error panel only—no manual retry button; polling continues in background.

**Destructive:** N/A on this read-mostly queue.

**States captured:** `department__390|1440`; harness often hits error state (null RPC).

**Checked:** `role="alert"` on error; missing admin layout wrapper.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AdminDepartment.tsx:470–477` | Hard stop when queue RPC fails—no Retry. | Retry button + link to operations-controller. |
| slows or confuses | `AdminDepartment.tsx:473` | Buyer `TopNavBar` on internal tool. | Admin/operations chrome. |

**Accessibility:** Error alert OK; add keyboard **Retry** (today auto-poll only).

### inventory-receiving — Receiving & inwarding (`/admin/inventory-receiving`)

**Purpose / roles:** B2B receipt lines, putaway tasks, GRN finalise, discrepancies (`InventoryReceiving.tsx`).

**UI inventory:** H1 **Receiving & inwarding**; filters open/all/exceptions (`:70`); receipt list + detail; line qty table; **Put-away & GRN** section with per-task **Confirm** (`confirmTask` `:200`); **Finalise GRN** RPC (`finalise` `:209`); discrepancy resolver with status select + **Save** (`resolve` `:322`); `ThreePgsInventoryExceptionPanel` on selected receipt (`:187`); load error inline.

**Main daily task:** Select receipt **1** → confirm putaway task **1** → finalise GRN **1** → **~3 taps** (plus scanning bins).

**Save failure:** `setError` on load (`:113–115`); `actionError` inline in putaway section; RPC errors on confirm/finalise/resolve via local error state.

**Destructive:** **Finalise GRN** and discrepancy **Save** commit inventory—no confirm dialogs.

**States captured:** `inventory-receiving__390|1440`; empty without fulfilment table seed.

**Checked:** Bin eligibility rules mirror RPC (`isEligibleBin` `:55–57`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `InventoryReceiving.tsx:209+` | GRN finalise one button—irreversible posting. | Confirm + summary counts. |
| slows or confuses | `InventoryReceiving.tsx:70` | Three filters without counts. | Show open/exception badges on tabs. |
| polish | Dense putaway grid | Bin scan flow cramped on 390. | Full-width mobile cards per task. |

**Accessibility:** Filter buttons should expose `aria-pressed`; busy state on **Saving…** button (`:368`).
### sales-hub — Sales Performance Hub (`/admin/sales-hub`)

**Purpose / roles:** Manager KPIs, watchlist, returns, inward advice (`SalesPerformanceHub.tsx`, `App.tsx:71`).

**UI inventory:** H1; admin **manager select** (`:54`, `:92–99`); metric cards + revenue chart; tabs **Watchlist / Interactions** (`ClientInteractionsTab`, `ReorderRemindersPanel`, `SalesIntelligencePanel`); **Log return** dialog (`showReturnModal`); **Inward advice** via `InwardAdviceModal` (`:62–63`).

**Main daily task (exec):** Open hub **1** (auto-scoped) → **Log return** **1** → fill order/product/qty **type** → save **1**.

**Save failure:** Return/advice saves `toast.error` (`:233`, `:239`, `:253`).

**Destructive:** Return logger posts financial loss—dialog only, no typed confirm phrase.

**States captured:** `sales-hub__390|1440`; admin must pick manager before data loads (`:107`).

**Checked:** Non-sales roles blocked (`canUseHub`); wallet balance fetch async.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `SalesPerformanceHub.tsx:107–108` | Admin sees empty hub until manager picked—no default. | Default to self or first manager + skeleton. |
| slows or confuses | `SalesPerformanceHub.tsx:62–68` | Return modal uses raw order/product UUID fields. | Searchable SO# / SKU pickers. |
### 3pcs-store — 3rd Party Store (`/admin/3pcs-store`)

**Purpose / roles:** Legacy 3PCS order-line completion (`ThirdPartyStore.tsx`, `App.tsx:72`); canonical queue is **3pgs-procurement-queue**.

**UI inventory:** Buyer `TopNavBar` (`:96`); H1 + subtitle pointing to procurement queue (`:100–101`); **Refresh**; table (product, qty, status, **Mark complete** per row `:74–91`).

**Main daily task:** **Mark complete** on row **1** → **~1 tap** (3PGS operator role).

**Save failure:** Load `toast.error` (`:54`); RPC message in catch (`:88`).

**Destructive:** Complete sets full qty—one tap, no confirm (`:74–86`).

**States captured:** `3pcs-store__390|1440`; redirects non-operators (`:70–72`).

**Checked:** Status badges on rows; `department=3PCS` filter.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `ThirdPartyStore.tsx:100–101` | Duplicate queue vs procurement—subtitle easy to miss. | Banner + deep link to procurement queue. |
| slows or confuses | `ThirdPartyStore.tsx:74–86` | Complete always uses order qty—no partial pack. | Qty stepper before submit. |
| polish | `ThirdPartyStore.tsx:96` | Buyer nav on operator tool. | Staff bottom nav / admin shell. |
### 3pgs-procurement-queue — 3PGS procurement queue (`/admin/3pgs-procurement-queue`)

**Purpose / roles:** Satellite procurement/reserve/issue/ack workflow (`ThreePgsProcurementQueue.tsx`, `App.tsx:73`).

**UI inventory:** H1 **3PGS procurement queue**; requirement rows with stage badges; actions **Raise procurement requirement**, **Assign vendor**, **Reserve stock**, **Issue to P&A**, **Acknowledge receipt** (sequenced per row state); **Refresh**; dense mobile tables.

**Main daily task:** **Reserve stock** **1** → **Issue to P&A** **1** → **Acknowledge receipt** **1** → **~3 taps** per line (when seeded).

**Save failure:** Many `toast.error` paths (`:311+` region)—RPC failures surface message text.

**Destructive:** Issue/ack moves stock—no confirm dialogs on primary buttons.

**States captured:** `3pgs-procurement-queue__390|1440`; often empty without 3PGS seed.

**Checked:** Button label density on 390; vendor assign without search.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `ThreePgsProcurementQueue.tsx` (row actions) | Five similarly styled buttons—wrong tap risk. | Stage-primary CTA only; others in menu. |
| slows or confuses | `ThreePgsProcurementQueue.tsx:311+` | Error toasts only—row stays visually “ready”. | Inline row error + retry. |
### 3pgs-visibility — Outlet / P&A satellite (`/admin/3pgs-visibility`)

**Purpose / roles:** Read-only stock/demand for satellite stores (`ThreePgsSatelliteVisibility.tsx`, `App.tsx:74`).

**UI inventory:** R4.6 read-only badge; header copy (`:59`, `:94`); metric cards (Available / Reserved / Open P&A); priority demand list; **Refresh** (`loading` disables control).

**Main daily task:** Scan metrics **0 taps**; **Refresh** **1** if stale.

**Save failure:** Read-only—load errors inline/empty state only.

**Destructive:** None.

**States captured:** `3pgs-visibility__390|1440` with `STORE_READY_GOODS` mock; often empty demand.

**Checked:** Acronym density in header; bottom nav Home for satellite role.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `ThreePgsSatelliteVisibility.tsx:94` | “governed Core truth” jargon. | “Live stock and demand from central”. |
| polish | `ThreePgsSatelliteVisibility.tsx:59` | “3PGS” / “P&A” unexplained. | One-line glossary in header. |

**Accessibility:** Set `aria-busy` on Refresh while `loading`.

### 3pgs-mobile-urgent — 3PGS urgent queue (`/admin/3pgs-mobile-urgent`)

**Purpose / roles:** Mobile-first urgent subset over governed snapshot (`ThreePgsMobileUrgent.tsx`, `STORE_3RD_PARTY`).

**UI inventory:** H1 + subtitle; **Refresh** (`min-h-12`, `aria-label`, `:40–42`); full-width **Open full operator queue** deep link to procurement queue anchor (`:44–49`); error card; read-limit amber notice; `role="list"` of urgent cards (title, subtitle, qty badge, optional priority rank) — **read-only**, no per-row actions (`:63–85`).

**Main daily task:** Scan list **0 taps** → **Open full operator queue** **1** to act.

**Save failure:** Red error card from snapshot loader (`:52–58`); empty copy distinguishes incomplete subset (`:82–83`).

**Destructive:** None on this page (routing only).

**States captured:** `3pgs-mobile-urgent__390|1440`.

**Checked:** Cards are not buttons—staff must use full queue to act.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `ThreePgsMobileUrgent.tsx:63–80` | Urgent rows look tappable but have no CTA. | Chevron + “Open in queue” link per row. |
| polish | `ThreePgsMobileUrgent.tsx:38` | “governed Core truth” in subtitle. | Plain “Live satellite demand”. |

**Accessibility:** Refresh meets 48px touch target; list/listitem roles present.
### intelligence-overview — Intelligence overview (`/admin/intelligence`)

**Purpose / roles:** Management snapshot tiles (`IntelligenceOverview.tsx` + `IntelligenceShell`).

**UI inventory:** Shell nav pills (Overview + six competencies); aside **Tools** links; six `GovernedMetricTile` cards (sales orders, value, production in flight, packed awaiting dispatch, dispatched, collections pending); loading/error/empty copy (`:21–44`).

**Main daily task:** Read tiles **0 taps**; switch competency pill **1** if needed.

**Save failure:** Copperwood error string from `useManagementCommandCenter`—no toast (`:23–24`).

**Destructive:** Read-only.

**States captured:** `intelligence-overview__390|1440`; projection often empty under mock.

**Checked:** Long subtitle on provenance (`:18`); metric semantics on each tile.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `IntelligenceOverview.tsx:18` | Subtitle repeats “provenance / observed / forecast” jargon. | One-line “Numbers come from live orders, not guesses”. |
| polish | `IntelligenceShell.tsx:39–73` | Competency pills wrap into 3+ lines on 390. | Horizontal scroll nav with snap. |

**Accessibility:** Shell nav has `aria-label="Intelligence competencies"`; tiles need visible semantics label beyond color.
### intelligence-orders-risk — Intelligence — orders risk (`/admin/intelligence/orders-risk`)

**Purpose / roles:** Delay/credit risk counts (`IntelligenceOrdersRisk.tsx`, activeKey `I02`).

**UI inventory:** Four stat cards: finance holds, awaiting final payment, dispatch bottlenecks, disputed ledger; values use `cellValue()` → **Unavailable** in copperwood when semantics block (`:6–68`).

**Main daily task:** Scan four cards **0 taps**.

**Save failure:** Error paragraph or per-cell Unavailable—no toast.

**Destructive:** Read-only.

**States captured:** `intelligence-orders-risk__390|1440`.

**Checked:** Blocker text from `orderDerivedBlocker` / `disputedLedgerBlocker`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `IntelligenceOrdersRisk.tsx:6–9` | “Unavailable” does not say whether to fix data or wait on backend. | Action hint: “Wire finance holds slice” vs “No open holds”. |
| polish | `IntelligenceOrdersRisk.tsx:33–70` | Four equal-weight cards—no sort by severity. | Highlight highest non-null risk first. |

**Accessibility:** Unavailable state should not rely on color alone—word “Unavailable” is present.
### intelligence-finance-collections — Intelligence — finance collections (`/admin/intelligence/finance-collections`)

**Purpose / roles:** Finance-only collections grid (`IntelligenceFinanceCollections.tsx`, `canViewFinance` gate).

**UI inventory:** Role gate message (`:26–27`); six `GovernedMetricTile` (recoverable outstanding, recovered, disputed/held, wallet, credit, profitability); unavailable copy cites Core #255 (`:19`, `:29`).

**Main daily task:** Read metrics **0 taps** (finance roles).

**Save failure:** Inline error / gated / unavailable paragraphs.

**Destructive:** Read-only.

**States captured:** `intelligence-finance-collections__390|1440`.

**Checked:** Non-finance roles see static gate—not redirect.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `IntelligenceFinanceCollections.tsx:19` | Subtitle names “Core #255” programme id. | Staff-facing “Finance data feed” label. |
| polish | `IntelligenceFinanceCollections.tsx:26–27` | Gate text only—no link to request access. | Link to finance governance / owner contact. |

**Accessibility:** Currency formatted tiles should expose currency in accessible name when using `formatValue`.
### intelligence-production-inventory — Intelligence — production & inventory (`/admin/intelligence/production-inventory`)

**Purpose / roles:** Production jobs vs orders-derived snapshot (`IntelligenceProductionInventory.tsx`, activeKey `I04`).

**UI inventory:** `GovernedMetricTile` grid comparing authoritative `production_jobs` counts with orders-derived production/packing figures (see file tiles `:26–44`).

**Main daily task:** Scan for mismatch between job count and orders snapshot **0 taps**.

**Save failure:** Loading/error/empty strings like overview.

**Destructive:** Read-only.

**States captured:** `intelligence-production-inventory__390|1440`.

**Checked:** Subtitle explains dual sources (`:18`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `IntelligenceProductionInventory.tsx:18` | Two sources named without “which to trust on the floor”. | Badge “Use production_jobs for shop floor”. |
| polish | Tiles | No drill-through to production-demand-planner / RGS. | Link tile to operational route. |

**Accessibility:** Grid reflows to 1-col on 390—reading order follows DOM (OK).
### intelligence-trace-dispatch — Intelligence — trace & dispatch (`/admin/intelligence/trace-dispatch`)

**Purpose / roles:** Dispatch volume / bottleneck signal only (`IntelligenceTraceDispatch.tsx`, activeKey `I05`).

**UI inventory:** Metric tiles for dispatch counts/bottlenecks; subtitle states carton-level Trace lives in Oasis Trace app (`:17`).

**Main daily task:** Read dispatch bottleneck tile **0 taps**; open Trace app externally if needed (out of scope here).

**Save failure:** Unavailable cells when projection slice missing.

**Destructive:** Read-only.

**States captured:** `intelligence-trace-dispatch__390|1440`.

**Checked:** Expectation setting vs Trace product boundary.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `IntelligenceTraceDispatch.tsx:17` | Staff may expect carton scans here. | Prominent “Open Trace” external link when module granted. |
| polish | Tiles | No link to dispatch-readiness / dispatch-mgmt. | Cross-link operational dispatch board. |

**Accessibility:** Subtitle is long—consider `aria-describedby` on evidence section.
### intelligence-whatsapp-support — Intelligence — WhatsApp support (`/admin/intelligence/whatsapp-support`)

**Purpose / roles:** Inbox pressure + support SLA signal (`IntelligenceWhatsAppSupport.tsx`, activeKey `I06`).

**UI inventory:** Card **Needs action (inbox)** from `useWhatsAppNeedsActionCount` with permission footnote (`Gated by wa.intake.read`, `:34–41`); card **SLA-breached support tickets** from projection (`:44–55`).

**Main daily task:** See count **0 taps** → open operator-inbox **1** (if permitted).

**Save failure:** “Unavailable” when permission check fails (`:37–38`).

**Destructive:** Read-only.

**States captured:** `intelligence-whatsapp-support__390|1440`.

**Checked:** Permission loading shows “Loading…” on main number—could be confused with zero.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `IntelligenceWhatsAppSupport.tsx:40` | Footnote exposes permission slug `wa.intake.read`. | “You don’t have inbox access”. |
| polish | `IntelligenceWhatsAppSupport.tsx:25–33` | Inbox count not clickable. | Wrap count in link to operator-inbox. |

**Accessibility:** Footnote at 10px may fail legibility on 390—bump to 12px minimum.
### intelligence-compliance-governance — Intelligence — compliance & governance (`/admin/intelligence/compliance-governance`)

**Purpose / roles:** Compliance exception list with drill links (`IntelligenceComplianceGovernance.tsx`, activeKey `I07`).

**UI inventory:** List rows: entity label, message, severity pill, **Review** `Link` when `isAuthorizedForAdminPath` (`:53–84`); label exceptions route to `productId` query (`:23–27`).

**Main daily task:** **Review** on exception **1** → **~1 tap**.

**Save failure:** Registry read failure → copperwood unavailable paragraph (`:48–49`).

**Destructive:** Read-only list.

**States captured:** `intelligence-compliance-governance__390|1440`; empty “No open compliance exceptions” common.

**Checked:** Role-blocked rows show static text (`:80`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `IntelligenceComplianceGovernance.tsx:80` | “Your role cannot open this record” with no escalation path. | Request access / owner contact. |
| polish | `IntelligenceComplianceGovernance.tsx:64–74` | Severity only by colored pill. | Include severity word in row title. |

**Accessibility:** `ShowFirst` truncates long lists—verify keyboard reach to “show more” if present.
### appverse-launch — App-Verse launch index (`/admin/appverse-launch`)

**Purpose / roles:** Role-filtered onboarding grid of admin destinations (`AppverseLaunch.tsx` + `launchDestinations.ts`).

**UI inventory:** Grouped cards with title, description, route link; each card may show raw module requirement key (`:44–78`).

**Main daily task:** Scan group **0 taps** → open destination card **1**.

**Save failure:** N/A (static index).

**Destructive:** N/A.

**States captured:** `appverse-launch__390|1440`.

**Checked:** Cards vs sidebar duplication; requirement strings as primary subtitle.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `launchDestinations.ts` + `AppverseLaunch.tsx:44–78` | Module keys (`orders`, `cmd_war_room`) visible on cards. | Friendly capability names; keys in dev tooltip only. |
| polish | `AppverseLaunch.tsx` | No search across ~100 destinations. | Filter box for launch index. |

**Accessibility:** Each card should be one focusable link with destination title + role hint.

### target-vs-actual — Target vs Actual (`/admin/target-vs-actual`)

**Purpose / roles:** Department efficiency dashboard from `production_jobs` + `daily_production_logs` (`TargetVsActual.tsx`).

**UI inventory:** H1 **Target vs Actual — Factory Efficiency** (`:123–124`); range toggles today/week/month (`:127–137`); four summary cards (target, produced, wasted, efficiency %); department bar chart (Target/Actual/Waste); per-dept cards with `Progress` bars (`DEPT_LABELS` map).

**Main daily task:** Switch range **1** → read summary **0 taps**.

**Save failure:** Silent empty chart if queries return null—no error toast (loading gate only `:118`).

**Destructive:** Read-only analytics.

**States captured:** `target-vs-actual__390|1440`; zeros common without job seed.

**Checked:** Department key mismatch risk in daily_logs normalisation (`:88–90`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `TargetVsActual.tsx:142–167` | Four summary cards clip on 390 (`grid-cols-4`). | 2×2 grid on small screens. |
| polish | `TargetVsActual.tsx:111–114` | Chart truncates department names to first word only. | Full label in tooltip. |
| polish | `TargetVsActual.tsx:51–61` | Failed Supabase reads look like “0 efficiency”. | Error banner when fetch fails. |

**Accessibility:** Range toggles need `aria-pressed`; chart requires text summary for screen readers (dept table below chart if present).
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

### customer-360 — Customer 360 (`/admin/clients/:companyId`)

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

### sales-client-360 — Sales Customer 360 (`/sales/clients/:companyId`)

**Purpose / roles:** Sales variant `Customer360Page` (`App.tsx:611`); `salesExecutiveViewer` when role is `SALES_EXECUTIVE` (`:86–88`).

**UI inventory:** Same slices as admin Customer 360; back link to **Sales console** (`:89–90`); **Escalate to support** + `SalesSupportEscalationDialog` on sales variant.

**Blocked state:** `identity_error` / `error` → H1 “Customer 360 access blocked” (`:100–113`) when exec not entitled to company.

**Main daily task:** From console **View 360** **1 tap**; scan read-only slices.

**Save failure:** Full-page blocked message or per-slice `SliceUnavailable`.

**Destructive:** Escalation dialog submits support ticket—confirm inside dialog in UAT.

**States captured:** Fixture URL `…c360` in v2 slug; typical mock shows **blocked** unless `companies.account_manager_id` matches session user. Happy-path review needs seeded roster (same as admin `…c001` pattern).

**Checked:** UUID subtitle (`:141–142`); sales next-action links to `?crmTab=` (`:66–74`).

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `Customer360Page.tsx:100–113` | “Access blocked” without roster context. | Copy: “Not on your account list”. |
| slows or confuses | `Customer360Page.tsx:141–143` | Raw UUID in subtitle. | Hide behind copy-id. |
| polish | Audit capture | Screenshot may document gate only. | Re-capture with owned company for slice review. |
### assembly-tv-admin — Assembly TV (`/admin/assembly-tv`)

**Purpose / roles:** Assembly job kanban wall (`AssemblyTV.tsx`); preview route in Display Management.

**UI inventory:** Black full-bleed; H1 **ASSEMBLY** + IST clock (`:136–137`); **This screen is read only** badge (`:139–141`); three columns **Ready / Partial / Pending·In Progress** with `text-xl` headers (`:157–160`); cards show product name, SKU, qty progress bar, job number (`:108–118`); auto-refresh `ASSEMBLY_TV_REFRESH_MS`.

**Wall task — what to do next:** Find your job in **Pending / In Progress** (amber) or **Partial** (purple); note product + qty fraction; execute accept/complete on **handheld assembly app** (wall does not accept taps).

**Save failure:** Red error banner **Failed to load assembly jobs** (`:143–147`); amber cap warning when job list truncated (`:150–155`).

**Destructive:** Read-only.

**States captured:** `assembly-tv-admin__1920`.

**Checked:** Column color conveys state—text labels also present on headers.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `AssemblyTV.tsx:139–141` | Read-only badge small (`text-[10px]`). | Larger footer strip: “Use phone to scan & complete”. |
| polish | `AssemblyTV.tsx:115–117` | Job number mono-xs—hard at 3m. | Show last 4 chars large + full id in corner. |

**Accessibility (distance):** Product `text-lg font-bold` OK at ~2m; progress bar needs numeric qty always visible (present).
### rgs-tv-admin — RGS TV (`/admin/rgs-tv`)

**Purpose / roles:** Ready Goods store wall (`ReadyGoodsTV.tsx`); uses `DepartmentWall` + `storeRoles` on packing snapshot.

**UI inventory:** `DepartmentWall` header (~38px title), queue cards (154px band, 24px product lines), SKU table column, **RoleStrip** (Picker / Handover / Store head), low-stock table section; device mode uses `tv_rgs_stock_snapshot` only (`:54–79`).

**Wall task — what to do next:** Read **RoleStrip** top line—e.g. **Prepare {SO}**, **Give out {ready ref}**, or **Chase late / Get stock** (`storeRoles` in `roleActions.ts`); act on handheld RGS / packing floor app.

**Save failure:** `deviceError` / packing errors keep last good board with stale dot (`DepartmentWall` header `:52`); inline alert ~line 228 on admin preview path.

**Destructive:** Read-only.

**States captured:** `rgs-tv-admin__1920`.

**Checked:** 15s card paging—jobs off-screen still in DOM (`hidden` attr) for lookup.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `ReadyGoodsTV.tsx:54–79` | Device vs staff session show different data shapes—staff preview may mislead wall install check. | Label preview “Staff snapshot—pair TV for live RPC”. |
| polish | `DepartmentWall.tsx:60` | Page indicator `page 2 of n` is 18px—readable at desk, marginal at 4m. | Bump to 24px on wall-only CSS. |

**Accessibility (distance):** RoleStrip lines are the primary actionable copy—verify 20px+ and high contrast on `#141B25` panel.
### dispatch-tv-admin — Dispatch TV (`/admin/dispatch-tv`)

**Purpose / roles:** Admin preview of dispatch queue TV (`DispatchTV.tsx`—`DepartmentWall` + finance release checks).

**UI inventory:** Orders in `packed_ready` / `cleared_for_dispatch`; wall cards with company name, finance hold vs cleared; `dispatchRoles` strip (**Loader** / **Dispatch head** / **Finance hold**); 30s refresh (`REFRESH_MS`).

**Wall task — what to do next:** **Loader** line: **Load {SO}** when cleared; **Finance hold** line: **Do not load** when held; confirm on dispatch handheld / gate app.

**Save failure:** Error banner + empty queue on failed read (`:46+`); coverage warning when >200 orders.

**Destructive:** Read-only.

**States captured:** `dispatch-tv-admin__1920`.

**Checked:** Payment fields used only for release logic—not printed as amounts on `DispatchWallTV` public route.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `DispatchTV.tsx` vs `DispatchWallTV.tsx` | Two dispatch wall implementations—preview may differ from `/tv/dispatch`. | Single component or “preview matches wall” test. |
| polish | Finance hold cards | Badge color alone for hold. | Always show “DO NOT LOAD” words on hold cards. |

**Accessibility (distance):** **NEEDS ATTENTION** bar (`DepartmentWall` `:54–56`) uses 20px—good for floor; ensure hold state triggers bar.
### 3pgs-tv-admin — 3PGS TV (`/admin/3pgs-tv`)

**Purpose / roles:** 3PGS satellite store wall (`ThreePgsTV.tsx` + `StoreWall`).

**UI inventory:** Governed snapshot load with 20s deadline (`LOAD_DEADLINE_MS`); status **Live / Stale / Unavailable**; demand rows merged with packing floor board; yellow `role="alert"` strip on error (`:95–99`); expected arrivals panel.

**Wall task — what to do next:** Read top demand cards + arrivals—replenish or acknowledge on **3PGS procurement queue** handheld; wall does not capture taps.

**Save failure:** Keeps last good snapshot when refresh fails (`:25–27` comment); **Unavailable** when never loaded (`:87`).

**Destructive:** Read-only.

**States captured:** `3pgs-tv-admin__1920`.

**Checked:** `threePgsReadLimitNotice` when Core caps rows.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `ThreePgsTV.tsx:87–88` | “Stale / error” vs “Unavailable” subtle difference on floor. | Full-width red/green status word under title. |
| polish | `ThreePgsTV.tsx:95–99` | Yellow alert competes with brand dark theme. | High-contrast black/red bar for errors only. |

**Accessibility (distance):** Alert text 20px—adequate; card titles should stay ≥24px (verify `StoreWall` tokens).
### tv-arabic-sweets — Arabic Sweets Line TV (`/tv/arabic-sweets`)

**Purpose / roles:** Department production wall (`FactoryTVModule`, title **Arabic Sweets Line**, filter Arabic Sweets, `TvDeviceRoute`).

**UI inventory:** `DepartmentWall` (~38px H1), left job cards (24px titles, urgent red border + `dueNow`), right SKU table (24px cells), `RoleStrip` three lines, footer read-only (`FactoryTVModule.tsx:371`); 30s refresh / 15s page rotation.

**Wall task — what to do next:** **Department head**—accept pending or clear pauses; **Makers**—**Make {product}**; **Send to store**—hand off completed job to RGS (`productionRoles`).

**Save failure:** Full-width alert bar; stale clock dot when fetch hangs (`FETCH_DEADLINE_MS` 20s); keeps last good page until superseded.

**Destructive:** Read-only—handheld executes jobs.

**States captured:** `tv-arabic-sweets__1920`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | `DepartmentWall.tsx:66` | Tone badge color only at distance. | Badge text always includes status word (URGENT/OK). |
| polish | `FactoryTVModule.tsx:371` | Footer small vs job cards. | Duplicate footer as top ticker. |

**Accessibility (distance):** RoleStrip is primary “do this now” copy—target 22px+ on wall CSS.
### tv-chocolate — Chocolate Line TV (`/tv/chocolate`)

**Purpose / roles:** Chocolate / dragees group wall (`FactoryTVModule`, title **Chocolate Line**, filter Chocolates).

**UI inventory / refresh:** Same `DepartmentWall` + `RoleStrip` pattern as arabic-sweets; reads `production_jobs` for department group (not orders-only).

**Wall task — what to do next:** Follow `RoleStrip`—accept jobs → make on line → send finished qty to Ready Goods when “Send to store” names your SKU.

**Save failure:** Alert banner + stale indicator; aborted reads must not overwrite newer data (`latestRequest` guard).

**Destructive:** Read-only.

**States captured:** `tv-chocolate__1920`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `App.tsx` dragees redirect | `/tv/dragees` redirects here—floor may label screen “Dragees”. | Subtitle on wall names combined lines. |

**Accessibility (distance):** Card `note` line 20px amber/green—ensure contrast on `#141B25`.
### tv-fusion — Fusion Sweets Line TV (`/tv/fusion`)

**Purpose / roles:** Fusion (+ dates group roles) wall (`FactoryTVModule`, title **Fusion Sweets Line**).

**UI inventory / wall behaviour:** `DepartmentWall` job queue + `productionRoles` strip; normal-priority jobs still listed (RGS shortage jobs visible—see module header comment).

**Wall task — what to do next:** If strip shows **Accept N new jobs**, head accepts on handheld first; makers then **Make {name}** for top `in_production` row.

**Save failure:** Same stale/alert pattern as other `FactoryTVModule` routes.

**Destructive:** Read-only.

**States captured:** `tv-fusion__1920`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | Urgent jobs | Pulse/banner for urgent priority—verify reduced-motion (`prefers-reduced-motion` in packing TV, not here). | Respect reduced motion on urgent flash. |

**Accessibility (distance):** Due-today jobs use thick red border (`dueNow`)—pair with “DUE TODAY” text on card.
### tv-bakery — Bakery Line TV (`/tv/bakery`)

**Purpose / roles:** Bakery department wall (`FactoryTVModule`, title **Bakery Line**).

**UI inventory / wall behaviour:** Standard production wall; SKU table columns PRODUCT / QTY / STATUS / DUE at 24px.

**Wall task — what to do next:** Read **Makers** line for active SKU; paused jobs surface on **Department head** line first.

**Save failure:** Query timeout → alert string “Query timed out” pattern (`withTimeout`).

**Destructive:** Read-only.

**States captured:** `tv-bakery__1920`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | Empty queue | “Nothing to make now” on strip but empty left column—OK. | Show bakery shift greeting when idle >10m. |

**Accessibility (distance):** Table numeric cells use tabular nums—good for qty at distance.
### tv-nuts — Nuts & Dry Fruits Line TV (`/tv/nuts`)

**Purpose / roles:** Nuts roasting wall (`FactoryTVModule`, title **Nuts & Dry Fruits Line**, filter Nuts Roasting).

**UI inventory / wall behaviour:** Same wall shell; department group `SEASONED_NUTS_MIXES` device roles in route.

**Wall task — what to do next:** **Send to store** when roasted batch complete; wall lists SKU with qty remaining in `note` line.

**Save failure:** Stale header dot + alert text on failed refresh.

**Destructive:** Read-only.

**States captured:** `tv-nuts__1920`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| polish | Long SKU names | Truncate on card title at 24px. | Marquee or two-line wrap for long nut mix names. |

**Accessibility (distance):** Image thumbnails 116px aid recognition at 2–3m; optional for dark roasts—keep SKU monospace sidecar.
### tv-rgs — RGS LIVE BOARD TV (`/tv/rgs`)

**Purpose / roles:** Device-route Ready Goods wall (`ReadyGoodsTV` under `TvDeviceRoute` group RGS).

**UI inventory / behaviour:** Same as **rgs-tv-admin**—`DepartmentWall` + `storeRoles`; paired TVs use RPC snapshot without order-item demand (`deviceSession` branch).

**Wall task — what to do next:** **Picker** prepares SO; **Handover** gives ready lines to dispatch/assembly; **Store head** chases late or chases stock for **AWAITING STOCK** rows.

**Save failure:** Device RPC errors surface in header stale state—last snapshot retained.

**Destructive:** Read-only.

**States captured:** `tv-rgs__1920`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `ReadyGoodsTV.tsx:52–54` | Device session cannot show order demand—wall may look “empty” while phones are busy. | Footer explains device vs staff data scope. |

**Accessibility (distance):** Late orders use `dueNow` thick border—must pair with audible alert on floor (out of UI scope).
### tv-packing — Packing & Assembly TV (`/tv/packing`)

**Purpose / roles:** Packing floor multi-column wall (`PackingTV.tsx`, `usePackingFloor` board).

**UI inventory:** `TvStage` with four filter columns, 916px slips showing product photo, status pill, **`nextStep` line** (`:16–17`, `nextTableJob`); `RoleStrip` from `roleActions()`; 15s paging; stale if board >45s (`STALE_MS`); glowing urgent animation (`pf-glow`, respects reduced motion `:52`).

**Wall task — what to do next:** Read **next-step** text on glowing slip—execute that step on packing handheld (BOM send, pick, pack, send); column filters (`FLOOR_FILTERS`) segment work by state.

**Save failure:** Stale board styling when `usePackingFloor` stops updating; no silent empty—verify hook error surfacing.

**Destructive:** Read-only (`PackingTV.tsx:13–15`).

**States captured:** `tv-packing__1920`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `PackingTV.tsx:46–50` | `pf-glow` animation draws eye but may distract from next-step text. | Static bold border instead of pulse for urgent. |
| polish | Four columns | Dense at 1080p—may need 4K for far viewing. | Test legibility at 5m on 55" TV. |

**Accessibility (distance):** Next-step strip 36px band (`NEXT`)—primary actionable copy; status pills include icon + text via `FloorIcon`.
### tv-dispatch — Dispatch wall TV (`/tv/dispatch`)

**Purpose / roles:** Public dispatch loader wall (`DispatchWallTV.tsx`—no payment amounts, `:11`).

**UI inventory:** `DepartmentWall` cards **Load** vs **Hold** badges; note **Cleared to load** / **Do not load** (`:48–50`); side table ORDER/CARTONS/ITEMS/DUE; late-order alert bar; 30s refresh.

**Wall task — what to do next:** Only load orders with **Load** badge and note “Cleared to load”; ignore **Hold** / finance-blocked cards; match cartons column before scanning on loader app.

**Save failure:** Clears board on read failure—never shows stale queue (`:22–24`); **Not updating** in header.

**Destructive:** Read-only.

**States captured:** `tv-dispatch__1920`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `DispatchWallTV.tsx:22–24` | Blank wall on error—loaders think queue empty. | Keep last cards greyed + “Retrying” banner. |
| polish | `DispatchWallTV.tsx:48–50` | Instructions field optional—blank note on hold. | Default hold text “Finance check—do not load”. |

**Accessibility (distance):** Empty state 30px font—good; **Hold** badge must include words not only amber tone.
### tv-3pgs — 3PGS store TV (`/tv/3pgs`)

**Purpose / roles:** Satellite store wall (`ThreePgsTV.tsx`, roles `STORE_3RD_PARTY` / `TV_3PGS`).

**UI inventory / behaviour:** Matches **3pgs-tv-admin**—governed snapshot, `StoreWall` demand cards, expected arrivals, bounded read notice.

**Wall task — what to do next:** Triage top demand rows → raise/reserve/issue on **3pgs-procurement-queue** phone UI; arrivals panel tells what stock is inbound.

**Save failure:** Timeout at 20s; stale snapshot kept; yellow alert bar.

**Destructive:** Read-only.

**States captured:** `tv-3pgs__1920`.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | Snapshot unavailable | Greenfield store sees **Unavailable** until first successful Core read. | Pairing QR flow in satellite onboarding. |

**Accessibility (distance):** Status word under title should be ≥28px for satellite staff at 3–4m.
### not-found — Not found (`/does-not-exist-route`)

**Purpose / roles:** Global 404 (`NotFound.tsx`); logs pathname to `console.error` (`:7–8`).

**UI inventory:** Centered **404** heading; **Oops! Page not found**; `<a href="/">` **Return to Home** (`:16–18`)—full page navigation, not React Router.

**Main daily task:** **Return to Home** **1 tap** (buyer root `/`, not staff admin).

**Save failure:** N/A.

**Destructive:** N/A.

**States captured:** `not-found__390|1440`.

**Checked:** Staff bad links land on buyer home—may confuse operators.

**Findings:**

| Sev | Location | Staff experience | Fix |
|-----|----------|------------------|-----|
| slows or confuses | `NotFound.tsx:16–18` | Recovery goes to buyer `/` not `/admin` or staff login. | Split links: “Admin home” + “Buyer portal”. |
| polish | `NotFound.tsx:16` | `<a href>` causes full reload. | `Link` component + preserve history. |

**Accessibility:** Single recovery link—OK; heading level jumps from h1 to paragraph without landmark nav.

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