import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Defaults = require('../js/data.js');
const Engine = require('../js/engine.js');
const { createStore } = require('../js/store.js');

test('calcOrder computes pieces, oven slots, subtotal, and unique-code total', () => {
  const order = {
    code: 'DBG-TEST-01',
    uniqueCode: 37,
    items: [
      { productId: 'rs-mixbox', qty: 2 },     // 2 * 6.0 slots = 12.0, 2 * 98000 = 196000
      { productId: 'art-sourdough', qty: 1 }  // 1 * 3.0 slots = 3.0,  1 * 85000 = 85000
    ]
  };
  const stats = Engine.calcOrder(order, Defaults.PRODUCTS);
  assert.equal(stats.pcs, 3);
  assert.equal(stats.slots, 15);
  assert.equal(stats.subtotal, 281000);
  assert.equal(stats.total, 281037);
});

test('getDayStats detects healthy, overbooked, and closed day states', () => {
  const days = [
    { id: 'd1', short: 'Thu', maxSlots: 10, closed: false },
    { id: 'd2', short: 'Fri', maxSlots: 10, closed: false },
    { id: 'd3', short: 'Sat', maxSlots: 10, closed: true }
  ];
  const orders = [
    { code: 'o1', dayId: 'd1', uniqueCode: 10, items: [{ productId: 'rs-mixbox', qty: 1 }] }, // 6 slots -> 60%
    { code: 'o2', dayId: 'd2', uniqueCode: 11, items: [{ productId: 'rs-mixbox', qty: 2 }] }  // 12 slots -> 120%
  ];

  const st1 = Engine.getDayStats(days[0], orders, Defaults.PRODUCTS);
  assert.equal(st1.usedSlots, 6);
  assert.equal(st1.freeSlots, 4);
  assert.equal(st1.pct, 60);
  assert.equal(st1.isOver, false);
  assert.equal(st1.loadTone, 'sage');

  const st2 = Engine.getDayStats(days[1], orders, Defaults.PRODUCTS);
  assert.equal(st2.usedSlots, 12);
  assert.equal(st2.freeSlots, 0);
  assert.equal(st2.pct, 120);
  assert.equal(st2.isOver, true);
  assert.equal(st2.loadTone, 'berry');

  const st3 = Engine.getDayStats(days[2], orders, Defaults.PRODUCTS);
  assert.equal(st3.loadTone, 'closed');
});

test('chooseAutoSlotDay fits open capacity, skips closed days, and falls back to least loaded', () => {
  const days = [
    { id: 'd1', short: 'Thu', maxSlots: 10, closed: true },
    { id: 'd2', short: 'Fri', maxSlots: 10, closed: false },
    { id: 'd3', short: 'Sat', maxSlots: 10, closed: false }
  ];
  const orders = [
    { code: 'o1', dayId: 'd2', uniqueCode: 10, items: [{ productId: 'rs-mixbox', qty: 1 }] } // d2 has 4 free
  ];
  const newOrderFit = {
    code: 'o2',
    uniqueCode: 12,
    items: [{ productId: 'rs-mixbox', qty: 1 }] // needs 6 slots
  };

  // d1 is closed, d2 only has 4 free -> picks d3 (10 free)
  const chosenFit = Engine.chooseAutoSlotDay(newOrderFit, days, orders, Defaults.PRODUCTS);
  assert.equal(chosenFit.id, 'd3');

  // If d3 is also heavily loaded (8 used -> 80%), fallback picks least-loaded open day (d2 at 60%)
  const heavyOrders = [
    ...orders,
    { code: 'o3', dayId: 'd3', uniqueCode: 13, items: [{ productId: 'rs-butter', qty: 8 }] } // 8 slots -> 80%
  ];
  const bigOrder = {
    code: 'o4',
    uniqueCode: 14,
    items: [{ productId: 'rs-mixbox', qty: 2 }] // needs 12 slots (none fits)
  };
  const fallback = Engine.chooseAutoSlotDay(bigOrder, days, heavyOrders, Defaults.PRODUCTS);
  assert.equal(fallback.id, 'd2');
});

test('calcBomForOrders accumulates ingredients and identifies shortages accurately', () => {
  const orders = [
    {
      code: 'o1',
      dayId: '2026-12-17',
      items: [{ productId: 'art-sourdough', qty: 2 }] // 900g flour, 220g levain, 2 kraftbag
    }
  ];
  const mats = [
    { id: 'flour', name: 'Flour', category: 'Base Dough', unit: 'g', displayUnit: 'kg', div: 1000, stock: 500, costPerDisplay: 20000 },
    { id: 'levain', name: 'Levain', category: 'Base Dough', unit: 'g', displayUnit: 'kg', div: 1000, stock: 1000, costPerDisplay: 18000 },
    { id: 'kraftbag', name: 'Bag', category: 'Packaging', unit: 'pc', displayUnit: 'pcs', div: 1, stock: 2, costPerDisplay: 3000 }
  ];

  const bom = Engine.calcBomForOrders(orders, Defaults.PRODUCTS, mats);
  assert.equal(bom.totalsByMatId.flour, 900);
  assert.equal(bom.totalsByMatId.levain, 220);
  assert.equal(bom.totalsByMatId.kraftbag, 2);
  assert.equal(bom.shortages.length, 1);
  assert.equal(bom.shortages[0].mat.id, 'flour');
  assert.equal(bom.shortages[0].missing, 400);
  assert.equal(bom.totalRestockCost, 8000);
});

test('calcProductMixMatrix and calcKitchenPrepSheet aggregate dough units and trays', () => {
  const days = [
    { id: 'd1', short: 'Thu 17' },
    { id: 'd2', short: 'Fri 18' }
  ];
  const orders = [
    {
      code: 'o1',
      dayId: 'd1',
      items: [
        { productId: 'rs-mixbox', qty: 2 },   // 2 boxes = 12 Roti Sisir dough units
        { productId: 'rs-butter', qty: 6 }    // 6 single = 6 Roti Sisir dough units
      ]
    },
    {
      code: 'o2',
      dayId: 'd2',
      items: [
        { productId: 'art-saltbread', qty: 3 } // 3 packs = 6 Salt Bread dough units
      ]
    }
  ];

  const matrix = Engine.calcProductMixMatrix(days, orders, Defaults.PRODUCTS);
  const mixRow = matrix.find(r => r.product.id === 'rs-mixbox');
  assert.equal(mixRow.byDay.d1, 2);
  assert.equal(mixRow.byDay.d2, 0);
  assert.equal(mixRow.totalQty, 2);
  assert.equal(mixRow.estTrays, 2);

  const prep = Engine.calcKitchenPrepSheet(orders, Defaults.PRODUCTS);
  assert.equal(prep.totalPieces, 11);
  assert.equal(prep.totalDoughUnits, 24);
  const rsDough = prep.baseDoughs.find(d => d.name === 'Roti Sisir Sweet Dough');
  assert.equal(rsDough.units, 18);
  assert.equal(rsDough.estTrays, 3);
});

test('sanitizeForSpreadsheet and buildBatchOrdersCsv prevent formula injection', () => {
  const payloads = ['=CMD()', '+1+1', '-2*3', '@SUM(A1:A2)', '\t=1', '\r=1'];
  for (const p of payloads) {
    assert.equal(Engine.sanitizeForSpreadsheet(p).startsWith("'"), true);
  }
  assert.equal(Engine.sanitizeForSpreadsheet('Normal Customer'), 'Normal Customer');

  const batch = { id: 'B1', days: [{ id: '2026-12-17' }] };
  const orders = [
    {
      code: 'DBG-1',
      batchId: 'B1',
      dayId: '2026-12-17',
      orderDate: '2026-12-15',
      customer: '=HYPERLINK("http://evil")',
      customerType: 'direct customer',
      channel: 'WhatsApp',
      stage: 'queued',
      fulfillment: 'Pickup',
      notes: '+SUM(1,2)',
      items: [{ productId: 'rs-butter', qty: 2 }]
    }
  ];

  const csv = Engine.buildBatchOrdersCsv(batch, orders, Defaults.PRODUCTS);
  assert.match(csv, /'=HYPERLINK/);
  assert.match(csv, /'\+SUM\(1,2\)/);
  assert.match(csv, /Roti Sisir Butter Cream/);
});

test('full-week (Mon-Sun) batch supports 7-day stats, closed-Monday auto-slot skip, and 7-day matrix', () => {
  const weekBatch = Defaults.INITIAL_BATCHES[0];
  assert.equal(weekBatch.days.length, 7);

  const batchOrders = Engine.getBatchOrders(Defaults.INITIAL_ORDERS, weekBatch.id);
  const scheduled = batchOrders.filter(o => Boolean(o.dayId));
  const stats = weekBatch.days.map(d => Engine.getDayStats(d, batchOrders, Defaults.PRODUCTS));
  assert.equal(stats.length, 7);
  assert.ok(stats.every(s => s.orders.length >= 1), 'every day Mon-Sun has at least 1 scheduled demo order');

  // If Monday is toggled closed, chooseAutoSlotDay skips Monday even if Monday has free capacity
  const clonedDays = weekBatch.days.map((d, idx) => (idx === 0 ? { ...d, closed: true } : { ...d }));
  const queuedOrder = batchOrders.find(o => !o.dayId);
  const chosen = Engine.chooseAutoSlotDay(queuedOrder, clonedDays, batchOrders, Defaults.PRODUCTS);
  assert.notEqual(chosen.id, clonedDays[0].id);

  // Mix matrix covers all 7 days
  const matrix = Engine.calcProductMixMatrix(weekBatch.days, scheduled, Defaults.PRODUCTS);
  const mixBoxRow = matrix.find(r => r.product.id === 'rs-mixbox');
  assert.equal(Object.keys(mixBoxRow.byDay).length, 7);
  assert.ok(mixBoxRow.totalQty > 0);
});

test('Model 2 labor hours, pay, coverage badges, batch economics, and role-safe CSV work accurately', () => {
  assert.equal(Engine.calcShiftHours('08:00', '13:30'), 5.5);
  assert.equal(Engine.calcShiftHours('22:00', '02:00'), 4);

  const staffMap = Engine.toStaffMap(Defaults.STAFF);
  const leadPay = Engine.calcShiftPay({ staffId: 'baker', start: '06:00', end: '14:00', ongkos: 0 }, staffMap);
  assert.equal(leadPay.hrs, 8);
  assert.equal(leadPay.wage, 0);
  assert.equal(leadPay.total, 0);

  const asstPay = Engine.calcShiftPay({ staffId: 'sari', start: '08:00', end: '13:00', ongkos: 20000 }, staffMap);
  assert.equal(asstPay.hrs, 5);
  assert.equal(asstPay.wage, 60000);
  assert.equal(asstPay.total, 80000);

  // Calibrated W50: Thu 17 is Tight, Sat 19 is Short 1.3h, Sun 20 is Covered
  const batch = Defaults.INITIAL_BATCHES[0];
  const batchOrders = Engine.getBatchOrders(Defaults.INITIAL_ORDERS, batch.id);
  const batchShifts = Engine.getBatchShifts(Defaults.INITIAL_SHIFTS, batch.id);
  const labors = batch.days.map(d =>
    Engine.getDayLaborStats(d, Engine.getDayStats(d, batchOrders, Defaults.PRODUCTS), batchShifts, staffMap, 0.28)
  );
  assert.equal(labors[3].coverageLabel, 'Tight');       // Thu 17
  assert.equal(labors[5].coverageLabel, 'Short 1.3h');  // Sat 19
  assert.equal(labors[5].coverageTone, 'berry');
  assert.equal(labors[6].coverageLabel, 'Covered');     // Sun 20

  // Closed day produces Off coverage label
  const closedStat = Engine.getDayLaborStats({ ...batch.days[0], closed: true }, { usedSlots: 0 }, batchShifts, staffMap, 0.28);
  assert.equal(closedStat.coverageLabel, 'Off');
  assert.equal(closedStat.coverageTone, 'closed');

  // Batch economics
  const econ = Engine.calcBatchEconomics(batchOrders, batchShifts, Defaults.PRODUCTS, Defaults.MATERIALS, staffMap);
  assert.ok(econ.grossRevenue > 0);
  assert.ok(econ.bomCost > 0);
  assert.ok(econ.laborCost > 0);
  assert.equal(econ.estMargin, econ.grossRevenue - econ.bomCost - econ.laborCost);

  // Formula-safe Timesheet CSV with Owner vs Staff column redaction
  const evilShift = [{ batchId: 'B1', dayId: '2026-12-19', staffId: 'sari', start: '08:00', end: '13:00', ongkos: 20000, status: 'Planned', notes: '=CMD()' }];
  const ownerCsv = Engine.buildTimesheetCsv(batch, evilShift, staffMap, true);
  assert.match(ownerCsv, /Fee\/Hour,Ongkos,Wage Fee,Total Fee/);
  assert.match(ownerCsv, /'=CMD\(\)/);

  const staffCsv = Engine.buildTimesheetCsv(batch, evilShift, staffMap, false);
  assert.doesNotMatch(staffCsv, /Fee\/Hour|Ongkos|Wage Fee|Total Fee/);
  assert.match(staffCsv, /Total Hours,Status,Notes/);
});

test('mapSheetPayloadToState groups Daily Orders, applies Planner Queue overrides, and respects Staff role', () => {
  const apiPayload = {
    role: 'staff',
    planner: {
      hasStatusColumn: true,
      plannerBatches: [
        { batchId: 'BATCH-LIVE-1', title: 'Live Week', status: 'OPEN', cutoff: '2026-12-20T21:00', dayId: '2026-12-19', dayShort: 'Sat 19', dayFull: 'Sat, 19 Dec', subtitle: 'Main PO', maxSlots: 56, closed: false, notes: '' },
        { batchId: 'BATCH-LIVE-1', title: 'Live Week', status: 'OPEN', cutoff: '2026-12-20T21:00', dayId: '2026-12-20', dayShort: 'Sun 20', dayFull: 'Sun, 20 Dec', subtitle: 'Weekend', maxSlots: 44, closed: false, notes: '' }
      ],
      plannerSpecs: [
        { itemVariant: 'Roti Sisir Butter Cream', productLine: 'Roti Sisir Satuan', slots: 1, traySize: 6, doughUnits: 1, doughGroup: 'Roti Sisir Sweet Dough', fillingGroup: 'Butter Cream', bomJson: '{}' },
        { itemVariant: 'Ongkos Kirim', productLine: 'Ongkos Kirim', slots: 0, traySize: 1, doughUnits: 0, doughGroup: 'None', fillingGroup: 'None', bomJson: '{}' }
      ],
      masterData: [
        { itemVariant: 'Roti Sisir Butter Cream', productLine: 'Roti Sisir Satuan', directPrice: 12000, resellerPrice: 9500 },
        { itemVariant: 'Ongkos Kirim', productLine: 'Ongkos Kirim', directPrice: 15000, resellerPrice: 15000 }
      ],
      dailyOrders: [
        { orderDate: '2026-12-16', deliveryDate: '2026-12-19', customerName: 'Demo Buyer', customerType: 'Direct Customer', channel: 'WhatsApp', itemVariant: 'Roti Sisir Butter Cream', qty: 4, notes: 'Morning', status: 'processed' },
        { orderDate: '2026-12-16', deliveryDate: '2026-12-19', customerName: 'Demo Buyer', customerType: 'Direct Customer', channel: 'WhatsApp', itemVariant: 'Ongkos Kirim', qty: 1, notes: '', status: 'queue' },
        { orderDate: '2026-12-15', deliveryDate: '2026-12-19', customerName: 'Done Buyer', customerType: 'Direct Customer', channel: 'WhatsApp', itemVariant: 'Roti Sisir Butter Cream', qty: 5, notes: '', status: 'done' },
        { orderDate: '2026-12-10', deliveryDate: '2026-12-19', customerName: 'Old Blank Buyer', customerType: 'Direct Customer', channel: 'WhatsApp', itemVariant: 'Roti Sisir Butter Cream', qty: 3, notes: '', status: '' },
        { orderDate: '2026-12-18', deliveryDate: '', customerName: 'Floating Buyer', customerType: 'Direct Customer', channel: 'WhatsApp', itemVariant: 'Roti Sisir Butter Cream', qty: 2, notes: '', status: 'queue' }
      ],
      plannerQueue: [
        { orderKey: '2026-12-19|Demo Buyer|WhatsApp', batchId: 'BATCH-LIVE-1', assignedDayId: '2026-12-20', customerName: 'Demo Buyer', fulfillment: 'GoSend Instant', itemsJson: '', notes: 'Moved to Sun' },
        { orderKey: 'PLANNER-001', batchId: 'BATCH-LIVE-1', assignedDayId: '2026-12-19', customerName: 'Queue Demo', fulfillment: 'Pickup', itemsJson: JSON.stringify([{ productId: 'rs-butter', qty: 2 }]), notes: 'Planner only', updatedAt: '2026-12-17T08:00:00Z' },
        { orderKey: 'PLANNER-002', batchId: 'BATCH-LIVE-1', assignedDayId: '', customerName: 'Unsched Planner', fulfillment: 'Pickup', itemsJson: JSON.stringify([{ productId: 'rs-butter', qty: 1 }]), notes: '', updatedAt: '2026-12-17T09:00:00Z' }
      ],
      plannerMaterials: [],
      plannerTeam: [{ id: 'sari', name: 'Sari', role: 'Assistant', isLead: false, rate: 0, defaultOngkos: 0 }],
      plannerShifts: []
    }
  };

  const mapped = Engine.mapSheetPayloadToState(apiPayload, Defaults, { activeTab: 'slots' });
  assert.equal(mapped.ownerView, false);
  assert.equal(mapped.batches.length, 1);
  assert.equal(mapped.orders.length, 4);

  const movedOrder = mapped.orders.find(o => o.orderKey === '2026-12-19|Demo Buyer|WhatsApp');
  assert.equal(movedOrder.dayId, '2026-12-20');
  assert.equal(movedOrder.batchId, 'BATCH-LIVE-1');
  assert.equal(movedOrder.fulfillment, 'GoSend Instant');
  const stats = Engine.calcOrder(movedOrder, mapped.products);
  assert.equal(stats.slots, 4); // Ongkos Kirim contributes 0 slots
  assert.equal(stats.subtotal, 4 * 12000 + 15000);

  const plannerOnly = mapped.orders.find(o => o.orderKey === 'PLANNER-001');
  assert.equal(plannerOnly.dayId, '2026-12-19');
  assert.equal(plannerOnly.batchId, 'BATCH-LIVE-1');
  assert.equal(plannerOnly.items[0].qty, 2);

  const floatingOrder = mapped.orders.find(o => o.customer === 'Floating Buyer');
  assert.equal(floatingOrder.dayId, null);
  assert.equal(floatingOrder.batchId, null);

  const unschedPlanner = mapped.orders.find(o => o.orderKey === 'PLANNER-002');
  assert.equal(unschedPlanner.dayId, null);
  assert.equal(unschedPlanner.batchId, null);
});

test('buildStaffingWhatsAppText and store v2->v3 migration preserve data cleanly', () => {
  const batch = Defaults.INITIAL_BATCHES[0];
  const staffMap = Engine.toStaffMap(Defaults.STAFF);
  const batchOrders = Engine.getBatchOrders(Defaults.INITIAL_ORDERS, batch.id);
  const batchShifts = Engine.getBatchShifts(Defaults.INITIAL_SHIFTS, batch.id);
  const dayLabors = batch.days.map(d =>
    Engine.getDayLaborStats(d, Engine.getDayStats(d, batchOrders, Defaults.PRODUCTS), batchShifts, staffMap, 0.28)
  );
  const wa = Engine.buildStaffingWhatsAppText(batch, dayLabors, staffMap);
  assert.match(wa, /Weekly Team Schedule/);
  assert.match(wa, /Sat 19 \[Short 1\.3h/);

  const v2Snapshot = {
    schemaVersion: 2,
    activeBatchId: batch.id,
    batches: Defaults.INITIAL_BATCHES,
    orders: [{ code: 'CUSTOM-V2', batchId: batch.id, dayId: null, customer: 'Saved V2', items: [{ productId: 'rs-butter', qty: 3 }] }]
  };
  const store = createStore(Defaults, { STORAGE_KEY: 'test_k', SCHEMA_VERSION: 3 });
  const imported = store.importJson(JSON.stringify(v2Snapshot));
  assert.equal(imported.schemaVersion, 3);
  assert.equal(imported.orders[0].code, 'CUSTOM-V2');
  assert.ok(Array.isArray(imported.staff) && imported.staff.length > 0);
  assert.ok(Array.isArray(imported.shifts) && imported.shifts.length > 0);

  assert.equal(Engine.isPastDay('2026-12-18', '2026-12-19'), true);
  assert.equal(Engine.isPastDay('2026-12-19', '2026-12-19'), false);
  assert.equal(Engine.isPastDay('2026-12-20', '2026-12-19'), false);
  assert.equal(Engine.isPastDay('invalid', '2026-12-19'), false);
});

test('calcDayLoafPlan enforces 5 tins/tray, Smoked Beef 5/tin, Mix Box rules, and separate ROTI-SISIR vs BREAD-LOAF sessions', () => {
  const prods = [
    { id: 'bc', name: 'Roti Sisir Butter Cream', line: 'Roti Sisir Satuan' },
    { id: 'mm', name: 'Roti Sisir Mocca Meises', line: 'Roti Sisir Satuan' },
    { id: 'sk', name: 'Roti Sisir Sarikaya', line: 'Roti Sisir Satuan' },
    { id: 'cc', name: 'Roti Sisir Cheese Cream', line: 'Roti Sisir Satuan' },
    { id: 'ch', name: 'Roti Sisir Choco Crunch Cheese', line: 'Roti Sisir Satuan' },
    { id: 'sb', name: 'Roti Sisir Smoked Beef', line: 'Roti Sisir Satuan' },
    { id: 'sh', name: 'Roti Tawar Shokupan Original', line: 'Roti Tawar Shokupan' },
    { id: 'cl', name: 'Cheese Loaf Bread Premium', line: 'Cheese Loaf Bread' },
    { id: 'mx', name: 'Paket Mix Box (Isi 6 pcs)', line: 'Paket Mix Box' },
    { id: 'mbc', name: 'Paket Mix - Butter Cream (Isi 2 pcs)', line: 'Roti Sisir Satuan' },
    { id: 'msk', name: 'Paket Mix - Sarikaya (Isi 1 pc)', line: 'Roti Sisir Satuan' }
  ];

  // 2 BC + 2 MM + 1 SK + 1 CC = 6 sweet slices = 1 tin (0 spare)
  // 1 Smoked Beef = 1 dedicated tin at 5 slices/tin (4 spare)
  // Both share ROTI-SISIR session -> 2 tins -> 1 tray -> 1 round
  const p1 = Engine.calcDayLoafPlan([
    { items: [{ productId: 'bc', qty: 2 }, { productId: 'mm', qty: 2 }, { productId: 'sk', qty: 1 }, { productId: 'cc', qty: 1 }, { productId: 'sb', qty: 1 }] }
  ], prods, { tinsPerTray: 5, traysPerRound: 2 });
  assert.equal(p1.totalLoaves, 2);
  assert.equal(p1.traysNeeded, 1);
  assert.equal(p1.ovenRounds, 1);
  assert.equal(p1.sessions.length, 1);
  assert.equal(p1.sessions[0].session, 'ROTI-SISIR');
  assert.equal(p1.groups.find(g => g.group === 'RS-SWEET').spareSlices, 0);
  assert.equal(p1.groups.find(g => g.group === 'RS-SMOKED-BEEF').spareSlices, 4);

  // Smoked Beef 6 slices at 5/tin -> 2 tins (4 spare)
  const pSb = Engine.calcDayLoafPlan([
    { items: [{ productId: 'sb', qty: 6 }] }
  ], prods, { tinsPerTray: 5, traysPerRound: 2 });
  assert.equal(pSb.groups[0].loaves, 2);
  assert.equal(pSb.groups[0].spareSlices, 4);

  // Separate sessions: 1 RS-SWEET (ROTI-SISIR) + 3 Shokupan + 2 Cheese Loaf (BREAD-LOAF = 5 tins)
  // Cannot bake together -> ROTI-SISIR: 1 tray/1 rnd + BREAD-LOAF: 1 tray/1 rnd = 2 trays / 2 rounds
  const pSep = Engine.calcDayLoafPlan([
    { items: [{ productId: 'ch', qty: 1 }, { productId: 'sh', qty: 3 }, { productId: 'cl', qty: 2 }] }
  ], prods, { tinsPerTray: 5, traysPerRound: 2 });
  assert.equal(pSep.sessions.length, 2);
  assert.equal(pSep.totalLoaves, 6);
  assert.equal(pSep.traysNeeded, 2);
  assert.equal(pSep.ovenRounds, 2);

  // Mix Box WITH breakdown rows -> skip parent Mix Box, count mbc (2) + msk (1) = 3 slices (1 tin, 3 spare)
  const pMixBreak = Engine.calcDayLoafPlan([
    { items: [{ productId: 'mx', qty: 1 }, { productId: 'mbc', qty: 1 }, { productId: 'msk', qty: 1 }] }
  ], prods, { tinsPerTray: 5, traysPerRound: 2 });
  const sweetBreak = pMixBreak.groups.find(g => g.group === 'RS-SWEET');
  assert.equal(sweetBreak.orderedUnits, 3);
  assert.equal(sweetBreak.loaves, 1);
  assert.equal(sweetBreak.hasAssumedMix, false);
  assert.equal(sweetBreak.bakeSession, 'ROTI-SISIR');

  // Standalone Mix Box WITHOUT breakdown rows -> assume 6 sweet slices (1 tin, 0 spare)
  const pMixOnly = Engine.calcDayLoafPlan([
    { items: [{ productId: 'mx', qty: 1 }] }
  ], prods, { tinsPerTray: 5, traysPerRound: 2 });
  const sweetMix = pMixOnly.groups.find(g => g.group === 'RS-SWEET');
  assert.equal(sweetMix.orderedUnits, 6);
  assert.equal(sweetMix.loaves, 1);
  assert.equal(sweetMix.hasAssumedMix, true);

  // Empty/null slicesPerLoaf falls back to inferred spec instead of dropping product
  const pBlankSlice = Engine.calcDayLoafPlan([
    { items: [{ productId: 'bc', qty: 2 }] }
  ], [{ id: 'bc', name: 'Roti Sisir Butter Cream', line: 'Roti Sisir Satuan', slicesPerLoaf: '' }], { tinsPerTray: 5, traysPerRound: 2 });
  assert.equal(pBlankSlice.totalLoaves, 1);
  assert.equal(pBlankSlice.groups[0].slicesPerLoaf, 6);

  // Max 5 rounds/day (2 trays/round, 5 tins/tray): 45 RS tins = 5 rnd (exact cap)
  // Adding 1 Shokupan tin (separate BREAD-LOAF session) -> 6/5 rnd (+1 over) despite 46 < 50 tins
  const pCapExact = Engine.calcDayLoafPlan([
    { items: [{ productId: 'bc', qty: 45 * 6 }] }
  ], prods, { tinsPerTray: 5, traysPerRound: 2, maxRoundsPerDay: 5 });
  assert.equal(pCapExact.ovenRounds, 5);
  assert.equal(pCapExact.freeRounds, 0);
  assert.equal(pCapExact.overRounds, 0);
  assert.equal(pCapExact.roundsPct, 100);
  assert.equal(pCapExact.isOverRounds, false);

  const pCapOver = Engine.calcDayLoafPlan([
    { items: [{ productId: 'bc', qty: 45 * 6 }, { productId: 'sh', qty: 1 }] }
  ], prods, { tinsPerTray: 5, traysPerRound: 2, maxRoundsPerDay: 5 });
  assert.equal(pCapOver.ovenRounds, 6);
  assert.equal(pCapOver.overRounds, 1);
  assert.equal(pCapOver.roundsPct, 120);
  assert.equal(pCapOver.isOverRounds, true);
});

