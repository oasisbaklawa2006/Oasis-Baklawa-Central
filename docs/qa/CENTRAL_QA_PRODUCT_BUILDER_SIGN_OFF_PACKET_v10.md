# Central QA Sign-Off Packet v10 — Product Builder carton mapping (111 → 10)

**Supersedes:** Central QA Sign-Off Packet v9 (in-flight; closed by this record)  
**Programme:** Appverse / AI Studio QA-01 & QA-02 (loose countable mapping)  
**UAT backend (required):** `txtvhhteyifqcgqxdtsi.supabase.co`  
**AI Studio change:** PR [#347](https://github.com/oasisbaklawa2006/oasis-ai-studio/pull/347) — commit `eaf43b9c2e0a04cdcdf5e07d394041174d41ae1d`  
**QA fixture product (do not delete):** `disposable-product-builder-qa-20261222`  
**Recorded (Asia/Calcutta):** 2026-12-22 23:04 IST  

**Hard boundaries observed:** No Production (`tcxvcatsqqertcnycuop`), no PR #744, no edits to BOM drafts `5faca86c-6cb3-4d83-9a4e-5c27385ae407` or `c01f2e16-20b2-4aa9-b353-fc08cc5aad7f`, no storage deletions.

---

## Final verdict: **NO-GO**

Live UAT closure is **blocked**. The agent run could not authenticate past Vercel Deployment Protection on the QA preview, could not confirm `VITE_SUPABASE_URL` = `txtvhhteyifqcgqxdtsi` in a loaded browser session, and could not obtain UAT-scoped Supabase credentials for `txtvhhteyifqcgqxdtsi` (injected service role / anon keys reject that project). Governed draft submissions and Approval Inbox verification therefore did not execute.

**Promotion gate:** Do **not** treat AI Studio Production (`oasis-ai-studio.vercel.app` → `tcxvcatsqqertcnycuop`) as cleared for 111→10 until this packet is re-run to **GO** on UAT.

---

## Gate matrix

| # | Requirement | Result | Evidence |
| --- | --- | --- | --- |
| G1 | QA preview build contains `eaf43b9`; record exact deployed SHA | **Partial — not browser-verified** | GitHub deployment `8765983232` (Preview, ref `eaf43b9`, Ready 2026-12-22 17:19 UTC). URLs: `https://oasis-ai-studio-qfko7a3or-oasisbaklawa2006-6222s-projects.vercel.app`, branch alias `https://oasis-ai-studio-git-curs-acce22-oasisbaklawa2006-6222s-projects.vercel.app`. Both redirect to Vercel SSO. |
| G2 | `loose_countable` carton mapping 111→10, 666→6, 888→4 | **Historical pass — rerun at G1 SHA required** | `archetypes.ts` at `eaf43b9`; Vitest 29/29 on branch `cursor/carton-mapping-111-ten-0f7b`. |
| G3 | `piecesForPackType("111")` = 4, `piecesForPackType("888")` = 10 (unchanged) | **Historical pass — rerun at G1 SHA required** | `archetypeCascade.ts` unchanged on PR branch; `productTypeCascadeSweep.test.ts` green. |
| G4 | Fresh governed `catalogue_product_drafts` for 111→10 and 666→6 | **Fail — not executed** | No UAT UI / RPC session. |
| G5 | Retain 888→4 PASS draft `61cb0da5-9862-403d-b353-26a11f452a8f` | **Not re-verified** | Inbox/DB unreachable from this run. |
| G6 | Approval Inbox hard-reload `?draftId=` DB + UI parity | **Fail — not executed** | SSO blocker. |
| G7 | Sanitized Network HAR (save/upload); zero 403/500/CORS | **Fail — not captured** | See `/opt/cursor/artifacts/uat-product-builder-har-summary-v10.md`. |
| G8 | PR #347 merged to `main` | **Pass (2026-12-22 23:09 IST)** | `gh pr view 347` → `state: MERGED`, `mergeCommit.oid`: `8a501ec030613cf6b28bbdf51945e2c2d7fd4030` (contains `eaf43b9`). *Fail at initial record time (22 Dec) was superseded by merge before reopen.* |

**Update (2026-12-24 02:08 IST):** G8 cleared on GitHub; **G1, G4–G7 remain open.** Verdict unchanged **NO-GO** until live UAT gates pass.

---

## New draft IDs (v10)

| Pack code | Expected carton | Draft UUID (v10) |
| --- | ---: | --- |
| 111 | 10 | **(not created)** |
| 666 | 6 | **(not created)** |
| 888 | 4 (carry-forward PASS) | `61cb0da5-9862-403d-b353-26a11f452a8f` (status not re-checked this run) |

---

## Static verification detail (G2–G3)

At commit `eaf43b9`, `loose_countable` defaults:

```text
primary_pack_presets: ["111", "666", "888"]
carton_mapping: { "111": 10, "666": 6, "888": 4 }
```

Piece cascade (`archetypeCascade.ts`): `111→4`, `666→6`, `888→10`.

**Commands run (AI Studio repo, PR branch):**

```bash
npm test -- --run src/features/productBuilder/productBuilder.test.ts \
  src/features/productAuthority/productTypeCascadeSweep.test.ts
```

Result: 2 files, 29 tests passed (2026-12-22 17:34 UTC).

---

## Live UAT blocker detail

1. **Vercel SSO:** Preview URLs return 302 to `vercel.com/sso-api` / login. Screenshots: `uat-sso-blocker-1.png`, `uat-sso-blocker-2.png` under `/opt/cursor/artifacts/`.
2. **Supabase project access:** MCP `list_projects` does not include `txtvhhteyifqcgqxdtsi`. REST with injected service role → `401 Invalid API key` against `txtvhhteyifqcgqxdtsi`. Direct Postgres to `db.txtvhhteyifqcgqxdtsi.supabase.co` unreachable from cloud pod (IPv6 route / credentials mismatch).
3. **Production Studio explicitly out of scope:** Public `oasis-ai-studio.vercel.app` bundle embeds `tcxvcatsqqertcnycuop` — not used for this sign-off.

---

## Unblock checklist (owner → re-run v10 → GO)

1. ~~Verify PR #347 is merged to `main` and record the merge SHA (G8).~~ **Done** — merge `8a501ec` (2026-12-22 23:09 IST).
2. Provide **Vercel Deployment Protection bypass** (automation secret or share link) for the QA preview deployment on `eaf43b9+`.
3. Confirm AI Studio preview env vars point at **`txtvhhteyifqcgqxdtsi`** (not Production).
4. Provide catalogue **contributor + reviewer** test identities for UAT (or run manual inbox steps; paste new draft UUIDs back).
5. Record the exact SHA of the loaded QA preview (G1), then re-run the G2 carton mapping and G3 piece-cascade tests against that exact commit; record the results and SHA. Historical source checks alone cannot satisfy G2 or G3 for a different deployed build. Create fresh governed 111→10 and 666→6 drafts (G4), re-verify the retained 888→4 draft (G5), and hard-reload the Approval Inbox with each `?draftId=` to confirm persisted DB/UI parity (G6). Capture a sanitized save/upload HAR and verify the G7 criteria. Record dated evidence and draft IDs for every gate; record **GO** only after all G1–G8 pass, including the merged PR verification. Until then the verdict remains **NO-GO**.

---

## Artefact index

| Artifact | Path |
| --- | --- |
| SSO blocker screenshots | `/opt/cursor/artifacts/uat-sso-blocker-1.png`, `uat-sso-blocker-2.png` |
| HAR summary (blocked) | `/opt/cursor/artifacts/uat-product-builder-har-summary-v10.md` |
| This packet | `Oasis-Baklawa-Central/docs/qa/CENTRAL_QA_PRODUCT_BUILDER_SIGN_OFF_PACKET_v10.md` |