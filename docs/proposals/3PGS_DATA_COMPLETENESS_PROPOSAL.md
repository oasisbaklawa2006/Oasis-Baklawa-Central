# 3PGS data completeness and backend-contract proposal

**Status: PROPOSAL ONLY. Documentation only. Nothing here is implemented, no migration exists, and no database was queried.**
Central owns no Supabase migrations; any contract change below belongs to `oasis-supabase-core` and needs Mission Control coordination first.

Evidence baselines: Central `main` `d1dc68ab` (loader `src/lib/threePgsSnapshotLoader.ts`, model `src/pages/admin/threePgsCommandCentreModel.ts`); Core `main` `4ae9262` (migrations cited by path below).

## 1. The defect (verified by reading code; live row counts NOT measured)

The 3PGS command centre, mobile-urgent page and TV wall all compute their headline numbers in the browser from capped reads (`loadThreePgsCommandCentreSnapshot`):

| Metric | Source read (all through the `dispatchDb` typed boundary) | Cap | Failure mode |
|---|---|---|---|
| Available, Reserved, Exceptions (damaged + expired + quarantine) | `inventory_stock_balances` where `location_code = '3PGS'`, `order(sku)` | `limit(1000)` | The sums cover only the first 1,000 rows by SKU. Beyond that the totals understate, with no warning. |
| Open procurement count | `b2b_procurement_requirements` where `destination_store_code = '3PGS'`, `order(created_at desc)`, **no status filter** | `limit(100)` | The cap is applied **before** the client-side "not closed" filter. Closed rows consume the 100 slots and an older still-open requirement can fall outside them. |
| Open assembly count | `b2b_assembly_3pgs_requirements` where status in (`open`, `partially_fulfilled`) | `limit(100)` | More than 100 open rows pins the count at 100. |
| Receipts awaiting GRN | `b2b_inventory_receipts` where `destination_store_code = '3PGS'`, newest first, no status filter | `limit(100)` | Same pre-filter cap as procurement. |
| Priority demand list | `b2b_3pgs_pending_demand_priority`, `order(priority_rank)` | `limit(100)` | Acceptable as a "top 100" display list; any count or total derived from it is not. |
| GRNs of those receipts | `b2b_inventory_grns` where `receipt_id in (...)`, no limit | implicit PostgREST max-rows (default 1,000) | Bounded by at most 100 receipt ids; low risk. |

`threePgsCommandCentreMetrics` then does `reduce`/`filter` over those capped arrays. Note there is no signal anywhere that a cap was reached.

Why Central cannot fix this alone: the `dispatchDb` boundary exposes only `select/eq/in/order/limit` (no keyset, `count`, or aggregate operators), and a correct aggregate must be computed by the database atomically with the rows it describes. Changing inventory/financial calculations client-side "to accommodate pagination" is out of bounds.

## 2. Canonical definitions that exist today (Core)

`b2b_3pgs_pending_demand_priority` - `supabase/migrations/20260820100000_3pgs_governed_fulfilment_authority.sql` (line ~660):

```sql
CREATE OR REPLACE VIEW public.b2b_3pgs_pending_demand_priority
WITH (security_invoker = true)
AS
SELECT 'pna'::text AS demand_source_type, 1 AS priority_rank, r.id AS demand_id,
       r.requirement_number AS demand_reference, r.product_id, r.sku,
       r.source_store_code AS location_code,
       (r.requested_qty - r.fulfilled_qty) AS outstanding_qty, r.priority, r.created_at
FROM public.b2b_assembly_3pgs_requirements r
WHERE r.status IN ('open', 'partially_fulfilled')
UNION ALL
SELECT ir.demand_source_type,
       CASE ir.demand_source_type WHEN 'outlet' THEN 2 WHEN 'b2b' THEN 3 WHEN 'internal' THEN 4 ELSE 5 END,
       ir.id, coalesce(ir.demand_reference, ir.reservation_number), ir.product_id, ir.sku,
       ir.location_code,
       (ir.requested_qty - ir.reserved_qty - ir.fulfilled_qty - ir.released_qty), ir.reservation_priority, ir.created_at
FROM public.inventory_reservations ir
WHERE ir.location_code IN ('3PGS','PACKING_ASSEMBLY','B2B_RAW')
  AND ir.demand_source_type IN ('outlet','b2b','internal')
  AND ir.reservation_status IN ('pending','partially_reserved')
  AND (ir.requested_qty - ir.reserved_qty - ir.fulfilled_qty - ir.released_qty) > 0;
-- REVOKE ALL ... FROM PUBLIC, anon (same migration)
```

Access model: `20260927120000_b2b_read_grant_uat52_repair.sql` defines `public.is_b2b_operator_satellite_reader(uuid)` (`is_internal_staff` and role <> `SALES_EXECUTIVE`; SECURITY DEFINER, `search_path = public`; EXECUTE revoked from PUBLIC/anon, granted to `authenticated`). The tables `b2b_inventory_receipts`, `b2b_inventory_grns`, `inventory_stock_balances`, `inventory_reservations` have SELECT policies on that predicate; `b2b_assembly_3pgs_requirements` has authenticated SELECT (writes revoked). Sales gets only `b2b_3pgs_sales_satellite_demand` and `b2b_3pgs_sales_satellite_stock_summary` (an existing aggregate projection - the precedent for the proposal below).

Not reproduced here (definition lives in the cited migrations; I did not copy it to avoid drift): `b2b_procurement_requirements` (`20260820100000...`, `20260828002000_3pgs_procurement_receipt_authority_repair.sql`), `b2b_inventory_receipts` (`20260803194132_phase2_b2b_store_fulfilment_contract.sql` and successors), `b2b_inventory_grns` (`20260805130000_phase4_inventory_putaway_grn.sql`). The closed-status sets used by the client (`CLOSED_PROCUREMENT_STATUSES`, `EXCLUDED_RECEIPT_STATUSES`, `OPEN_ASSEMBLY_STATUSES`, finalised-GRN test) live in the Central model today; Core must confirm or replace them.

## 3. Proposed contract (for Core / Mission Control to decide)

One read-only summary relation, e.g. `public.b2b_3pgs_command_centre_summary` (security-invoker view, or a STABLE SECURITY INVOKER function), one row for the 3PGS location:

| column | definition |
|---|---|
| `available_qty`, `reserved_qty`, `picked_qty` | SUM over **all** `inventory_stock_balances` rows at `3PGS` |
| `exception_qty` | SUM(damaged + expired + quarantine) over all rows |
| `balance_row_count` | rows summed (reconciliation against the list) |
| `open_procurement_count` | requirements at destination `3PGS` whose status is not closed (set owned by Core) |
| `open_assembly_count` | status in (`open`, `partially_fulfilled`) |
| `receipts_awaiting_grn_count` | receipts at `3PGS`, not excluded, with no finalised GRN |
| `as_of` | `transaction_timestamp()` for the freshness label |

Authority/RLS: SELECT only; the same `is_b2b_operator_satellite_reader(auth.uid())` gate (operators only; Sales keeps its dedicated projection and must not read this); `REVOKE ALL ... FROM PUBLIC, anon`; no new write path; no new authority. Detail lists stay capped for display, and each list read also needs a total (`count=exact` header or the summary above) so the UI can say "showing 100 of N".

Aggregate semantics: computed in one statement/snapshot so the figures are mutually consistent; no `LIMIT`; deterministic; indexed on `location_code` / `destination_store_code` and status.

## 4. Verification Core should require (pgTAP / migration tests)
- Below / at / above 1,000 balance rows and 100 requirement/receipt rows: the summary equals an independent `SUM`/`COUNT` over the whole table.
- Closed procurement/receipt rows older than 100 newer rows do not hide an older open one.
- Role gate: anon and non-staff denied; `SALES_EXECUTIVE` denied; operator staff allowed; no cross-store leakage.
- Forward-only migration; no manual production SQL (Core governance).

## 5. Central consumer changes (only after Core ships and is deployed)
1. Add the summary read to the loader (fail-closed: a summary error fails the snapshot as today).
2. `threePgsCommandCentreMetrics` returns the server numbers for the six metrics; the client-side `reduce`/`filter` over capped lists is removed for those.
3. Lists show "showing N of M" from `total_count`.
4. Tests: loader mapping; model passes server numbers through unchanged; list banner iff `total > shown`; below/at/above each cap.
Companion PR #710 already gives the TV an honest unavailable/stale state and cancellable reads; it does not alter any of these numbers.

## 6. Interim, Central-only, low-risk option (not implemented; awaiting a decision)
A visible "computed from the first N rows - may be incomplete" banner whenever a list length equals its cap (the pattern `DispatchTV` already uses). It changes no number.

## 7. Rollback
Core: a forward migration dropping the new relation (nothing else depends on it until Central adopts it). Central: revert the consumer PR; the old capped reads remain valid because no existing relation is modified.

## 8. Open questions for Mission Control
- Realistic 3PGS row counts (needs a read-only count from the owner; Production and Genie QA were not queried).
- Ownership of the closed-status sets (Core should own them).
- Whether the summary should also serve the TV/mobile pages or only the command centre.
