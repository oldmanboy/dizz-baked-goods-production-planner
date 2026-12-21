# Project Progress & Session Ledger

## Master Checklist
### Features
- [x] Connect optional `DIZZ_PLANNER_CONFIG.APPS_SCRIPT_URL` read/write adapter in `js/store.js` when merging into `dizz-baked-goods-order-recap`
- [ ] Add batch-specific holiday/promo capacity presets and per-oven rack constraints (deck oven vs. convection oven separation)
- [ ] Port `js/engine.js` pure functions (`getDayLaborStats`, `calcBatchEconomics`) into `dizz-baked-goods-webapp/backend/src/services/`

### Bugs & Tech Debt
- [x] Mask `Ongkos` and rate inputs inside Shift & Team modals when in Staff View (`js/app.js`)
- [x] Preserve `localStorage` data across schema bumps via `migrateState` (`js/store.js`)
- [x] Show Lead `Ongkos` in timesheet/summary when `> 0`, unify `.toFixed(1)` slot display, and remove unused keys in `js/config.js`

### Chore & Docs
- [x] Install `handoff` and `handoff-md` skills and add `.agents/rules/progress-governance.md`
- [x] Install `ponytail`, `ponytail-review`, and `ponytail-audit` skills and add `apps-script/Code.gs` setup docs in `README.md`
- [x] Install `caveman` skill (`.agents/skills/caveman/SKILL.md` and global skill registry)

## Session Log
### 2026-12-21 — [FEAT] Add 5 rounds/day oven cap (2 trays/round, 5 tins/tray)
- **Files / Trackers Updated:** `js/config.js`, `js/engine.js`, `js/app.js`, `tests/engine.test.mjs`, `PROGRESS.md`
- **Achieved:** Added `MAX_ROUNDS_PER_DAY: 5` to `js/config.js`. Extended `Engine.calcDayLoafPlan` to return `maxRoundsPerDay`, `freeRounds`, `overRounds`, `roundsPct`, and `isOverRounds` (summed across separate `ROTI-SISIR` and `BREAD-LOAF` sessions, so 45 RS tins + 1 Shokupan tin = `6/5 rnd` over cap despite 46 < 50 tins). Updated Tab 1 day columns and Tab 2 Prep Sheet to display `X/5 rnd` and highlight overflow in berry. Added exact-cap and over-cap unit tests. Verified `11/11` unit tests and JS syntax checks.
- **Still Missing:** Commit/push local changes to `origin/main` (including prior review fixes) and verify on GitHub Pages.
- **Next Suggested Action:** Commit/push all local fixes, check live `X/5 rnd` counts on GitHub Pages, and optionally align `maxSlots` or fill in `Proof Mins` / `Bake Mins`.

### 2026-12-21 — [FIX] Apply ponytail-review fixes (Code.gs I:L read, Mix Box seed, slicesPerLoaf guard)
- **Files / Trackers Updated:** `apps-script/Code.gs`, `js/engine.js`, `tests/engine.test.mjs`, `PROGRESS.md`
- **Achieved:** Updated `readPlannerPayload_` in `apps-script/Code.gs` to read 12 columns (`A:L`) from `Planner Product Specs` so `loafGroup`, `slicesPerLoaf`, `proofMins`, and `bakeMins` sync back from the Sheet. Changed Mix Box seed `slicesPerLoaf` from `1` to `6` in `inferSpecForVariant_`. Guarded `calcDayLoafPlan` against `''`/`null` `slicesPerLoaf` values. Added tests for standalone Mix Box fallback and empty `slicesPerLoaf`. Verified `11/11` unit tests pass.
- **Still Missing:** Paste updated `apps-script/Code.gs` into Apps Script (**Deploy -> New version**), commit/push local changes, and test live sync.
- **Next Suggested Action:** Re-deploy `apps-script/Code.gs`, commit/push these fixes, and verify columns I:L sync in the planner UI.

### 2026-12-21 — [FIX] Make unscheduled/incoming queue independent of active batch & install caveman skill
- **Files / Trackers Updated:** `js/app.js`, `js/engine.js`, `tests/engine.test.mjs`, `.agents/skills/caveman/SKILL.md`, `PROGRESS.md`
- **Achieved:** Decoupled the unscheduled/incoming queue (`!o.dayId`) from `batchId` so switching batches no longer changes the queue list, nav badge, KPI card, or `Auto-Slot All` source. Assigning an order attaches `order.batchId = batch.id`; returning an order to queue clears `batchId` to `null` (and sends `''` to `upsert_order_slot`). Updated `mapSheetPayloadToState`, `simulateIncomingOrder`, `newOrderForm`, `renderBomTab` batch cards (removed per-batch queued count), and `bomIncludeQueue`. Installed official `JuliusBrussee/caveman` skill globally and in `.agents/skills/caveman/SKILL.md`. Verified `11/11` unit tests and JS syntax checks.
- **Still Missing:** Verify live sync and batch switching on GitHub Pages (optional: review live sheet data or fill in `Proof Mins` / `Bake Mins` next).
- **Next Suggested Action:** Test switching batches in the UI with live orders (queue stays constant while day columns switch), then review live sync results or add `Proof Mins` / `Bake Mins` scheduling.

### 2026-12-20 — [DOCS] Confirm live Google Sheet updated & session handoff
- **Conversation:** [Baking Session & Tray Rules](conversation://v1/default/jetski_remote_agents_3p_devbox/242764fa-ac5e-4691-9422-85f423874843)
- **Files / Trackers Updated:** `PROGRESS.md`
- **Achieved:** User confirmed the live Google Sheet has been updated with the latest `apps-script/Code.gs` and `setupPlannerTabs()` changes (Column P `Status` sync, `Planner Product Specs` Columns I:L, `RS-SMOKED-BEEF` = `5` slices/tin). Local and `origin/main` are clean at `adcfa99` with `11/11` unit tests passing.
- **Still Missing:** Fill in optional `Proof Mins` / `Bake Mins` values when ready for duration scheduling, and verify live Tab 1/Tab 2 counts against real `Queue`/`Processed` orders.
- **Next Suggested Action:** Test **Connect & Sync** on GitHub Pages against the updated sheet (confirming `ROTI-SISIR` vs `BREAD-LOAF` session counts and two-way `Status` updates), then pick the next open item from the Master Checklist.

### 2026-12-20 — [FEAT] 5 tins/tray, Smoked Beef 5/tin & separate ROTI-SISIR vs BREAD-LOAF sessions
- **Conversation:** [Baking Session & Tray Rules](conversation://v1/default/jetski_remote_agents_3p_devbox/242764fa-ac5e-4691-9422-85f423874843)
- **Files / Trackers Updated:** `js/config.js`, `apps-script/Code.gs`, `js/engine.js`, `js/app.js`, `tests/engine.test.mjs`, `PROGRESS.md`
- **Achieved:** Updated `TINS_PER_TRAY` to `5` (2 trays/oven = max 10 tins/session). Updated Smoked Beef (`RS-SMOKED-BEEF`) to `5` slices/tin (with safe `6 -> 5` backfill in `setupPlannerTabs()`), kept the 5 sweet Roti Sisir variants at `6` slices/tin shared (`RS-SWEET`). Separated baking sessions so all 6 Roti Sisir variants (+ Paket Mix) share `ROTI-SISIR`, while `Shokupan` + `Cheese Loaf` share `BREAD-LOAF` and never mix with Roti Sisir. Restored the Tab 1 day-column tin/tray/round summary line and added session counts to Tab 2 Prep Sheet. Verified `11/11` unit tests.
- **Still Missing:** None (user confirmed Google Sheet updated).
- **Next Suggested Action:** Test live sync on GitHub Pages and verify `RS-SMOKED-BEEF` (`5`/tin) and `ROTI-SISIR` vs `BREAD-LOAF` session counts.

### 2026-12-19 — [FEAT] Loaf-tin pooling, spare slices, 2-tray oven rollup & time scaffolding
- **Conversation:** [Loaf-Tin & Oven Spec Alignment](conversation://v1/default/jetski_remote_agents_3p_devbox/242764fa-ac5e-4691-9422-85f423874843)
- **Files / Trackers Updated:** `apps-script/Code.gs`, `js/config.js`, `js/engine.js`, `js/app.js`, `tests/engine.test.mjs`, `PROGRESS.md`
- **Achieved:** Added optional `Loaf Group`, `Slices / Loaf`, `Proof Mins`, and `Bake Mins` columns to `Planner Product Specs` (with safe backfill in `setupPlannerTabs()`). Added `Engine.inferLoafSpec` and `Engine.calcDayLoafPlan` (`RS-SWEET` shared pooling, `RS-SMOKED-BEEF` dedicated loaf, `Paket Mix Box` breakdown/assumed-sweet handling, `tinsPerTray=4`, `traysPerRound=2`). Surfaced loaves/trays/oven rounds on Tab 1 and a checkable **Loaf Tins & Spare Slices** card on Tab 2 Prep Sheet. Verified `11/11` unit tests.
- **Still Missing:** Re-deploy updated `apps-script/Code.gs` and run `setupPlannerTabs()` once to backfill Columns I:L on `Planner Product Specs`; update `TINS_PER_TRAY` and fill `Proof Mins` / `Bake Mins` whenever ready.
- **Next Suggested Action:** Run `setupPlannerTabs()` in Apps Script (**Deploy -> New version**), verify Columns I:L in `Planner Product Specs`, and check Tab 1/Tab 2 loaf counts on live orders.

### 2026-12-19 — [FEAT] Two-way Status-only sync, past-day visual locks, cutoff fix & Tab 1 cleanup
- **Conversation:** [Daily Orders Status Sync & UI Polish](conversation://v1/default/jetski_remote_agents_3p_devbox/242764fa-ac5e-4691-9422-85f423874843)
- **Files / Trackers Updated:** `apps-script/Code.gs`, `js/engine.js`, `js/app.js`, `css/styles.css`, `tests/engine.test.mjs`, `PROGRESS.md`
- **Achieved:** Added `syncDailyOrderStatus_` in `apps-script/Code.gs` (writes **only** `Daily Orders` Column P `Status` = `Processed`/`Queue` when `upsert_order_slot` runs, leaving Columns `A:O` untouched) and passed `status` from `assignOrderToDay`/`autoSlotAll`. Added `Engine.isPastDay` visual-only locks on Tab 1 day columns, Tab 2 Kitchen day pills, and Tab 4 labor day cards/timesheet rows. Fixed verbose Cutoff timestamp via `fmtDateTime_` + `formatCutoff`, and removed the `Kitchen` link button from Tab 1 day columns. Verified `10/10` unit tests.
- **Still Missing:** Re-deploy updated `apps-script/Code.gs` in Google Sheets and test live two-way Status toggle with a real `Queue` order.
- **Next Suggested Action:** Paste/deploy `apps-script/Code.gs` (**New version**) and confirm slotting an order flips `Daily Orders!P` from `Queue` to `Processed`.

### 2026-12-19 — [FIX] Sync unified apps-script/Code.gs with Status column support
- **Conversation:** [Add Column P Status & unify Code.gs](conversation://v1/default/jetski_remote_agents_3p_devbox/85def842-94bf-48a6-8e4b-31acbc2ae646)
- **Files / Trackers Updated:** `apps-script/Code.gs`, `PROGRESS.md`
- **Achieved:** Synced the unified, verified `apps-script/Code.gs` from `oldmanboy/dizz-baked-goods-order-recap` (`9c95b34`) into this repo (`df93d3c`), fixing the missing `hasDailyOrdersStatusCol_` helper and 16-column `readDailyOrders_` read, adding case-insensitive `Queue`/`Processed` filtering in `readPlannerPayload_`, and defaulting new `doPost` orders to `Queue` with `LockService` + strict formula protection. Column P (`Status`: `Queue`/`Processed`/`Done`) is already live on the Google Sheet (`Daily Orders!P1:P1953`).
- **Still Missing:** Paste updated `apps-script/Code.gs` into the Google Sheet Apps Script editor and re-deploy a new Web App version.
- **Next Suggested Action:** Re-deploy `apps-script/Code.gs` in Apps Script (**Deploy -> Manage deployments -> Edit -> New version -> Deploy**) and test **Connect & Sync** on GitHub Pages.

### 2026-12-17 — [FEAT] Filter Daily Orders by Status (queue / processed only)
- **Conversation:** [Daily Orders Status Filter](conversation://v1/default/jetski_remote_agents_3p_devbox/242764fa-ac5e-4691-9422-85f423874843)
- **Files / Trackers Updated:** `apps-script/Code.gs`, `js/engine.js`, `tests/engine.test.mjs`, `PROGRESS.md`
- **Achieved:** Added optional Column P (`Status`) detection in `apps-script/Code.gs` (`hasDailyOrdersStatusCol_`, `readDailyOrders_`, `readPlannerPayload_`) and `Engine.mapSheetPayloadToState` so the planner monitors `Daily Orders` and includes only `queue` and `processed` rows (ignoring `done` and blank historical rows once `P1 = Status` is present). Verified `10/10` unit tests.
- **Still Missing:** Add `Status` header in `Daily Orders!P1` on the live sheet with `queue`/`processed`/`done` values and deploy the updated `Code.gs`.
- **Next Suggested Action:** Add `Status` in `Daily Orders!P1`, paste/deploy `apps-script/Code.gs`, and test `Connect & Sync` on GitHub Pages.

### 2026-12-17 — [FEAT] Add non-destructive Google Sheet sync adapter, Apps Script bridge & audit fixes
- **Conversation:** [Google Sheet Sync & Ponytail Audit](conversation://v1/default/jetski_remote_agents_3p_devbox/242764fa-ac5e-4691-9422-85f423874843)
- **Files / Trackers Updated:** `apps-script/Code.gs`, `js/config.js`, `js/engine.js`, `js/store.js`, `js/app.js`, `index.html`, `tests/engine.test.mjs`, `README.md`, `PROGRESS.md`
- **Achieved:** Built backwards-compatible `apps-script/Code.gs` (`scope=planner`, `setupPlannerTabs()` for 6 additive `Planner *` tabs, zero writes to existing 11 tabs, server-side Staff payroll redaction), added `Engine.mapSheetPayloadToState`, `store.fetchLiveSheet`/`postSheetAction`, header `Demo Mode` / `Live Sheet` modal, and resolved all `/ponytail-audit` findings (`10/10` unit tests passing).
- **Still Missing:** User needs to paste `apps-script/Code.gs` into the Sheet's Apps Script editor, run `setupPlannerTabs()` (or connect `gsheets` plugin for direct tab creation), and deploy a new Web App version.
- **Next Suggested Action:** Deploy `apps-script/Code.gs` in the live Google Sheet, run `setupPlannerTabs()`, and test **Connect & Sync** from GitHub Pages.

### 2026-12-17 — [CHORE] Add progress-governance rule and initialize PROGRESS.md
- **Conversation:** [Install handoff skill](conversation://2d407eaa-394a-447c-9b68-e527b7b122e6)
- **Files / Trackers Updated:** `.agents/rules/progress-governance.md`, `PROGRESS.md`
- **Achieved:** Installed `handoff` and `handoff-md` skills globally, added `.agents/rules/progress-governance.md` to the repository, and initialized `PROGRESS.md` per the governance rule.
- **Still Missing:** None
- **Next Suggested Action:** Review and merge the branch/PR, then continue with the next item in `ANTIGRAVITY_HANDOFF.md` or the Master Checklist.
