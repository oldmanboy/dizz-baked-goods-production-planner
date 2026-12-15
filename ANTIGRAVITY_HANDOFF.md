# Antigravity Handoff & Project Rules

Use this document when iterating on **Dizz Baked Goods — Production Planner Prototype** or merging it into `dizz-baked-goods-order-recap` / `dizz-baked-goods-webapp`.

## Hard Constraints
1. **Zero real PII or private HPP/margin/payroll numbers in Git**: All demo orders, phone numbers (`+62 812-0000-XXXX`), material costs, and team wage rates/Ongkos must remain fictional/illustrative unless moved behind authenticated server APIs (`apps-script/Code.gs` or `dizz-baked-goods-webapp` Phase 2 admin routes).
2. **Preserve Owner vs. Staff privacy separation**: When merging Tab 4 (`Team Shifts & Hours`) into `dizz-baked-goods-order-recap`, keep shift schedules and logged hours accessible to `Staff` while protecting hourly pay rates, payroll totals, and batch margin behind `OWNER_PASSCODE`.
3. **Preserve the Warm Artisan Bakery design system**: Cream `#FAF6F0`, Oat `#F3ECE1`, Espresso `#2C1E16`, Caramel `#C47533`, Caramel Dark `#A35C22`, Brioche `#E2A44D`, Sage `#3F6B48`, Berry `#B33A3A`, Playfair Display + Inter, and `assets/logo.png`. Keep Vanilla CSS self-contained so GitHub Pages runs with zero build step.
4. **Spreadsheet formula-injection defense**: Keep `Engine.sanitizeForSpreadsheet()` on every CSV/Excel export cell (including timesheet exports) starting with `=`, `+`, `-`, `@`, `\t`, or `\r`.
5. **Repository abstraction (`js/store.js`)**: All persistence passes through `Store` (`load`, `save`, `reset`, `exportJson`, `importJson`) so swapping `localStorage` for Google Apps Script or REST APIs leaves `js/engine.js` and UI code intact.

## Suggested Next Iterations
- Connect optional `DIZZ_PLANNER_CONFIG.APPS_SCRIPT_URL` read/write adapter in `js/store.js` when merging into `dizz-baked-goods-order-recap`.
- Add batch-specific holiday/promo capacity presets and per-oven rack constraints (e.g., deck oven vs. convection oven separation for Sourdough vs. Roti Sisir).
- Port `js/engine.js` pure functions (including `getDayLaborStats` and `calcBatchEconomics`) into `dizz-baked-goods-webapp/backend/src/services/` as part of Phase 2 / Phase 6.
