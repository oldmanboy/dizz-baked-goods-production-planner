# Dizz Baked Goods — Production Planner Prototype

Interactive, zero-build production planning prototype for **Dizz Baked Goods**, built in the Warm Artisan Bakery design system of [`dizz-baked-goods-order-recap`](https://oldmanboy.github.io/dizz-baked-goods-order-recap/) and domain-aligned with [`dizz-baked-goods-webapp`](https://github.com/oldmanboy/dizz-baked-goods-webapp).

**Live GitHub Pages:** https://oldmanboy.github.io/dizz-baked-goods-production-planner/

> **Prototype Data Notice:** All customer names, phone numbers (`+62 812-0000-XXXX`), order amounts, recipe grams, and material unit costs in this repository are **illustrative fictional demo data** persisted in `localStorage`. Zero real PII or private spreadsheet data is stored in Git.

---

## Core Modules

1. **Full-Week Day Slots & Order Queue (`1. Day Slots & Order Queue`)**
   - Horizontal **Incoming Queue** strip across the top with drag-and-drop and 1-click `Mon–Sun` quick-slot assignment (`Auto-Fit` / `Auto-Slot All`).
   - Full-width **7-column (`Mon–Sun`) oven-slot capacity board** with 10-segment capacity meters, overbooking alerts, and open/closed day toggles.
   - Highlight filtering by product line (`Roti Sisir`, `Loaf & Shokupan`, `Artisan Breads`).
   - Bake-day product mix & tray matrix across all 7 bake days in the active PO batch.

2. **Kitchen Processing Board — Tentative (`2. Kitchen Processing`)**
   - Bridges `webapp` payment verification (`Verify QRIS`) into bakery kitchen execution (`Queued for Bake` &rarr; `Dough & Proofing` &rarr; `Baking & Filling` &rarr; `Packed & Ready`).
   - **Kanban Board**: Drag cards across stages or advance/revert via buttons.
   - **Prep Table**: High-density order fulfillment list filtered by bake day, stage, and search.
   - **Dough & Filling Sheet**: Aggregates base dough batches (`Roti Sisir Sweet Dough`, `Shokupan Loaf Dough`, `Sourdough Bulk Dough`, etc.), fillings (`Butter Cream`, `Cheese Cream`, `Smoked Beef Cheese`, `Choco Crunch Cheese`, `Sarikaya`, `Mocca Meises`), and packaging sleeves/boxes with interactive checkable prep rows and print stylesheet support (`@media print`).

3. **Production Batches & Batch Materials / BOM (`3. Batches & Materials (BOM)`)**
   - Manage multiple PO batches (`OPEN`, `IN_PRODUCTION`, `LOCKED`, `COMPLETED`), adjust daily slot limits, or add extra bake days.
   - Auto-calculates ingredient requirements (`Base Dough`, `Fillings & Toppings`, `Packaging`) for the whole batch or a single bake day, with optional inclusion of the unscheduled queue.
   - Inline editable **On-Hand Stock** inputs and **Edit BOM** per SKU to test purchase restock alerts and copy a formatted WhatsApp restock list.
   - Formula-injection-safe CSV export (`sanitizeForSpreadsheet`) and full JSON snapshot export/import.

4. **Team Shifts & Hours — Model 2 (`4. Team Shifts & Hours`)**
   - Keeps fixed daily oven-slot limits intact on Tab 1 while surfacing clickable **Labor Coverage Badges** (`Covered`, `Tight`, `Short Xh`, `Off`) comparing staffed hours against recommended hours per scheduled slot (`0.28h/slot` default, editable).
   - **Kitchen Timesheet Log**: Tracks `Tanggal`, `Nama`, `Start`, `End`, `Total Hrs`, `Fee/hr`, `Ongkos` (transport), `Total Fee`, `Planned`/`Worked` status, and `Notes`, with formula-safe CSV export matching Dizz's timesheet sheets.
   - **Owner / Staff Role View Toggle**: Mirrors `order-recap`'s `OWNER_PASSCODE` split by masking hourly rates, Ongkos, payroll totals, and batch margin when switched to Staff View (including redacted Staff View CSV exports).

---

## Local Development & Testing

```bash
# Run unit tests for slot math, BOM shortages, prep aggregation & CSV defense (Node 22+)
node --test tests/engine.test.mjs

# Preview locally with any static file server
python3 -m http.server 4173
```

---

## Live Google Sheet Sync (Non-Destructive)

1. Open your Google Sheet (`2026 Master Template; Dizz Baked Goods Order & Transaction Recap`) &rarr; **Extensions** &rarr; **Apps Script**.
2. Paste [`apps-script/Code.gs`](apps-script/Code.gs) into `Code.gs` and **Save** (backwards-compatible with `dizz-baked-goods-order-recap` — keeps `scope=ops`, `scope=vault`, and `STAFF_PASSCODE` / `OWNER_PASSCODE` untouched).
3. Run **`setupPlannerTabs()`** once (or use **Dizz Planner &rarr; Setup Planner Tabs** from the Sheet menu) to create the 6 additive `Planner *` tabs (`Planner Batches & Slots`, `Planner Order Queue`, `Planner Product Specs`, `Planner Materials`, `Planner Team`, `Planner Shifts`) without modifying any existing tab.
4. Click **Deploy &rarr; Manage deployments &rarr; New version** and click **Demo Mode** in the planner header to connect with your passcode.

## Merge Guide: Into `dizz-baked-goods-order-recap`

1. **Copy pure domain engine (`js/engine.js`)**: Add `calcOrder`, `getDayStats`, `calcBomForOrders`, `calcKitchenPrepSheet`, and `sanitizeForSpreadsheet` into `dizz-baked-goods-order-recap`.
2. **Map live `Daily Orders` & `Master Data`**: Map `order-recap`'s Google Apps Script payload (`dailyOrders` where `deliveryDate` maps to `dayId`, and `itemVariant` maps to product SKU) into `Engine.calcBomForOrders` and `Engine.calcProductMixMatrix`.
3. **Preserve `apps-script/Code.gs` rules**: Keep `existingFormulas` checks, ignore `Reseller ` tab, ignore `Customer Type` = `'-'` or blank, and optionally store `Production Batch`, `Slot Limit`, and `Kitchen Stage` in new restricted sheet tabs behind `STAFF_PASSCODE`.

## Migration Path: Into `dizz-baked-goods-webapp`

- **Types alignment**: `js/data.js` stages map to `backend/src/types/domain.ts` (`PAID_PENDING_VERIFICATION` -> `verify_qris`, `VERIFIED_PAID` -> `queued`/`prep`/`baking`/`ready`), and `BatchInfo` extends directly with per-day `maxSlots`.
- **Phase 2 Admin Portal**: Promote Tab 1 (Day Slots) & Tab 2 (Kitchen Processing) into `/admin` routes backed by `IOrderRepository`.
- **Phase 6 Kitchen Prep Sheet**: Reuse `calcKitchenPrepSheet` and `calcBomForOrders` logic in backend TypeScript services for printable baker prep sheets.
