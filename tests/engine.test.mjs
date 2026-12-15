import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Defaults = require('../js/data.js');
const Engine = require('../js/engine.js');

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
