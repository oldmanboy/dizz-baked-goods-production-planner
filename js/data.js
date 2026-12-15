// =============================================================================
// Dizz Baked Goods — Production Planner Default Demo Catalog, Batches & Orders
// =============================================================================
// NOTE: All orders, customer names, phone numbers (+62 812-0000-XXXX), BOM
// quantities, and material unit costs below are illustrative FICTIONAL DEMO
// DATA for prototyping Day Slots, Kitchen Queue, and Batch BOM calculations.

(function (global) {
  'use strict';

  const STAGES = [
    {
      id: 'verify_qris',
      label: 'Verify QRIS',
      short: 'Verify QRIS',
      nextLabel: 'Verify Paid -> Queue',
      webappStatus: 'PAID_PENDING_VERIFICATION',
      tone: 'amber'
    },
    {
      id: 'queued',
      label: 'Queued for Bake',
      short: 'Queued',
      nextLabel: 'Start Dough & Prep',
      webappStatus: 'VERIFIED_PAID',
      tone: 'caramel'
    },
    {
      id: 'prep',
      label: 'Dough & Proofing',
      short: 'Dough & Proof',
      nextLabel: 'Into Oven / Filling',
      webappStatus: 'VERIFIED_PAID',
      tone: 'cocoa'
    },
    {
      id: 'baking',
      label: 'Baking & Filling',
      short: 'Bake & Fill',
      nextLabel: 'Mark Packed & Ready',
      webappStatus: 'VERIFIED_PAID',
      tone: 'brioche'
    },
    {
      id: 'ready',
      label: 'Packed & Ready',
      short: 'Ready',
      nextLabel: null,
      webappStatus: 'VERIFIED_PAID',
      tone: 'sage'
    }
  ];

  // Stock calibrated intentionally so Batch 1 (W50) surfaces 3 realistic
  // shortages (butter, cheese, chococrunch) out-of-the-box for restock testing.
  const MATERIALS = [
    // Base Dough
    { id: 'flour',      name: 'High-Protein Bread Flour', category: 'Base Dough', unit: 'g',  displayUnit: 'kg',  div: 1000, stock: 22000, costPerDisplay: 22000 },
    { id: 'butter',     name: 'Unsalted Butter',          category: 'Base Dough', unit: 'g',  displayUnit: 'kg',  div: 1000, stock: 2600,  costPerDisplay: 145000 },
    { id: 'milk',       name: 'Full Cream Milk',          category: 'Base Dough', unit: 'ml', displayUnit: 'L',   div: 1000, stock: 6000,  costPerDisplay: 21000 },
    { id: 'eggs',       name: 'Eggs (Whole)',             category: 'Base Dough', unit: 'pc', displayUnit: 'pcs', div: 1,    stock: 180,   costPerDisplay: 2800 },
    { id: 'sugar',      name: 'Cane & Icing Sugar',       category: 'Base Dough', unit: 'g',  displayUnit: 'kg',  div: 1000, stock: 5500,  costPerDisplay: 19000 },
    { id: 'milkpowder', name: 'Full Cream Milk Powder',   category: 'Base Dough', unit: 'g',  displayUnit: 'kg',  div: 1000, stock: 2400,  costPerDisplay: 112000 },
    { id: 'yeast',      name: 'Instant Yeast',            category: 'Base Dough', unit: 'g',  displayUnit: 'g',   div: 1,    stock: 450,   costPerDisplay: 140 },
    { id: 'levain',     name: 'Sourdough Levain Starter', category: 'Base Dough', unit: 'g',  displayUnit: 'kg',  div: 1000, stock: 4500,  costPerDisplay: 18000 },

    // Fillings & Toppings
    { id: 'cheese',      name: 'Cheddar & Cream Cheese',  category: 'Fillings & Toppings', unit: 'g', displayUnit: 'kg', div: 1000, stock: 1200, costPerDisplay: 135000 },
    { id: 'smokedbeef',  name: 'Smoked Beef & Mayo Mix',  category: 'Fillings & Toppings', unit: 'g', displayUnit: 'kg', div: 1000, stock: 2200, costPerDisplay: 175000 },
    { id: 'chococrunch', name: 'Choco Crunch Paste',      category: 'Fillings & Toppings', unit: 'g', displayUnit: 'kg', div: 1000, stock: 650,  costPerDisplay: 98000 },
    { id: 'chocolate',   name: 'Dark Chocolate 70%',      category: 'Fillings & Toppings', unit: 'g', displayUnit: 'kg', div: 1000, stock: 2500, costPerDisplay: 195000 },
    { id: 'sarikaya',    name: 'Sarikaya Jam',            category: 'Fillings & Toppings', unit: 'g', displayUnit: 'kg', div: 1000, stock: 1800, costPerDisplay: 72000 },
    { id: 'mocca',       name: 'Mocca Cream & Meises',    category: 'Fillings & Toppings', unit: 'g', displayUnit: 'kg', div: 1000, stock: 1600, costPerDisplay: 84000 },
    { id: 'garlic',      name: 'Garlic Herb Butter',      category: 'Fillings & Toppings', unit: 'g', displayUnit: 'kg', div: 1000, stock: 1200, costPerDisplay: 68000 },

    // Packaging
    { id: 'sleeve',   name: 'Roti Sisir Sleeve & Label',  category: 'Packaging', unit: 'pc', displayUnit: 'pcs', div: 1, stock: 180, costPerDisplay: 1200 },
    { id: 'mixbox',   name: 'Paket Mix Box Carton Isi 6', category: 'Packaging', unit: 'pc', displayUnit: 'pcs', div: 1, stock: 30,  costPerDisplay: 6500 },
    { id: 'kraftbag', name: 'Artisan / Loaf Kraft Bag',   category: 'Packaging', unit: 'pc', displayUnit: 'pcs', div: 1, stock: 85,  costPerDisplay: 3200 }
  ];

  const PRODUCTS = [
    {
      id: 'rs-butter',
      name: 'Roti Sisir Butter Cream',
      short: 'RS Butter',
      line: 'Roti Sisir',
      category: 'Non-Cheese',
      doughGroup: 'Roti Sisir Sweet Dough',
      fillingGroup: 'Butter Cream',
      doughUnits: 1,
      slots: 1.0,
      traySize: 6,
      price: 15000,
      bom: { flour: 65, butter: 24, milk: 30, eggs: 1, sugar: 20, milkpowder: 8, yeast: 2, sleeve: 1 }
    },
    {
      id: 'rs-cheese',
      name: 'Roti Sisir Cheese Cream',
      short: 'RS Cheese',
      line: 'Roti Sisir',
      category: 'Cheese',
      doughGroup: 'Roti Sisir Sweet Dough',
      fillingGroup: 'Cheese Cream',
      doughUnits: 1,
      slots: 1.0,
      traySize: 6,
      price: 18000,
      bom: { flour: 65, butter: 20, milk: 30, eggs: 1, sugar: 16, milkpowder: 8, yeast: 2, cheese: 28, sleeve: 1 }
    },
    {
      id: 'rs-sarikaya',
      name: 'Roti Sisir Sarikaya',
      short: 'RS Sarikaya',
      line: 'Roti Sisir',
      category: 'Non-Cheese',
      doughGroup: 'Roti Sisir Sweet Dough',
      fillingGroup: 'Sarikaya Jam',
      doughUnits: 1,
      slots: 1.0,
      traySize: 6,
      price: 16000,
      bom: { flour: 65, butter: 16, milk: 30, eggs: 1, sugar: 14, milkpowder: 8, yeast: 2, sarikaya: 30, sleeve: 1 }
    },
    {
      id: 'rs-mocca',
      name: 'Roti Sisir Mocca Meises',
      short: 'RS Mocca',
      line: 'Roti Sisir',
      category: 'Non-Cheese',
      doughGroup: 'Roti Sisir Sweet Dough',
      fillingGroup: 'Mocca Meises',
      doughUnits: 1,
      slots: 1.0,
      traySize: 6,
      price: 16000,
      bom: { flour: 65, butter: 18, milk: 30, eggs: 1, sugar: 15, milkpowder: 8, yeast: 2, mocca: 28, sleeve: 1 }
    },
    {
      id: 'rs-chococrunch',
      name: 'Roti Sisir Choco Crunch Cheese',
      short: 'RS Choco Cheese',
      line: 'Roti Sisir',
      category: 'Cheese',
      doughGroup: 'Roti Sisir Sweet Dough',
      fillingGroup: 'Choco Crunch Cheese',
      doughUnits: 1,
      slots: 1.0,
      traySize: 6,
      price: 19000,
      bom: { flour: 65, butter: 16, milk: 30, eggs: 1, sugar: 14, milkpowder: 8, yeast: 2, chococrunch: 32, cheese: 18, sleeve: 1 }
    },
    {
      id: 'rs-smokedbeef',
      name: 'Roti Sisir Smoked Beef',
      short: 'RS Smoked Beef',
      line: 'Roti Sisir',
      category: 'Smoke Beef',
      doughGroup: 'Roti Sisir Sweet Dough',
      fillingGroup: 'Smoked Beef Cheese',
      doughUnits: 1,
      slots: 1.2,
      traySize: 6,
      price: 22000,
      bom: { flour: 68, butter: 16, milk: 30, eggs: 1, sugar: 10, milkpowder: 8, yeast: 2, smokedbeef: 38, cheese: 18, sleeve: 1 }
    },
    {
      id: 'rs-mixbox',
      name: 'Paket Mix Box Roti Sisir (Isi 6)',
      short: 'Mix Box (6)',
      line: 'Roti Sisir',
      category: 'Paket Mix',
      doughGroup: 'Roti Sisir Sweet Dough',
      fillingGroup: 'Assorted Mix Box (6)',
      doughUnits: 6,
      slots: 6.0,
      traySize: 1,
      price: 98000,
      bom: { flour: 390, butter: 112, milk: 180, eggs: 6, sugar: 95, milkpowder: 48, yeast: 12, cheese: 46, chococrunch: 32, sarikaya: 30, mocca: 28, sleeve: 6, mixbox: 1 }
    },
    {
      id: 'loaf-shokupan',
      name: 'Roti Tawar Shokupan Original',
      short: 'Shokupan',
      line: 'Loaf & Shokupan',
      category: 'Shokupan',
      doughGroup: 'Shokupan Loaf Dough',
      fillingGroup: 'None (Plain Loaf)',
      doughUnits: 1,
      slots: 2.5,
      traySize: 2,
      price: 45000,
      bom: { flour: 280, butter: 40, milk: 160, eggs: 1, sugar: 32, milkpowder: 20, yeast: 4, kraftbag: 1 }
    },
    {
      id: 'loaf-cheese',
      name: 'Cheese Loaf Bread Premium',
      short: 'Cheese Loaf',
      line: 'Loaf & Shokupan',
      category: 'Loaf Bread',
      doughGroup: 'Shokupan Loaf Dough',
      fillingGroup: 'Grated Cheese Fill',
      doughUnits: 1,
      slots: 2.5,
      traySize: 2,
      price: 55000,
      bom: { flour: 280, butter: 42, milk: 155, eggs: 1, sugar: 26, milkpowder: 20, yeast: 4, cheese: 95, kraftbag: 1 }
    },
    {
      id: 'art-sourdough',
      name: 'Country Sourdough Loaf',
      short: 'Sourdough',
      line: 'Artisan Breads',
      category: 'Artisan Sourdough',
      doughGroup: 'Sourdough Bulk Dough',
      fillingGroup: 'None (Artisan Crust)',
      doughUnits: 1,
      slots: 3.0,
      traySize: 2,
      price: 85000,
      bom: { flour: 450, levain: 110, kraftbag: 1 }
    },
    {
      id: 'art-saltbread',
      name: 'Garlic Butter Salt Bread (2 pcs)',
      short: 'Salt Bread',
      line: 'Artisan Breads',
      category: 'Brioche & Soft Buns',
      doughGroup: 'Enriched Salt Dough',
      fillingGroup: 'Garlic Herb Butter',
      doughUnits: 2,
      slots: 1.5,
      traySize: 6,
      price: 45000,
      bom: { flour: 140, butter: 48, milk: 65, sugar: 12, yeast: 3, garlic: 26, kraftbag: 1 }
    },
    {
      id: 'art-babka',
      name: 'Dark Chocolate & Hazelnut Babka',
      short: 'Choc Babka',
      line: 'Artisan Breads',
      category: 'Sweet Bakes & Pastries',
      doughGroup: 'Enriched Brioche Dough',
      fillingGroup: '70% Dark Choc Ganache',
      doughUnits: 1,
      slots: 2.5,
      traySize: 2,
      price: 90000,
      bom: { flour: 300, butter: 90, milk: 100, eggs: 2, sugar: 65, yeast: 5, chocolate: 140, kraftbag: 1 }
    }
  ];

  const INITIAL_BATCHES = [
    {
      id: 'BATCH-202612-W50',
      title: 'Mid-Dec Full-Week Roti Sisir & Bread PO',
      status: 'IN_PRODUCTION',
      cutoff: '2026-12-13T21:00',
      notes: 'Active full-week bake cycle (Mon–Sun) covering Roti Sisir Mix Boxes, Shokupan, and Weekend Sourdough.',
      days: [
        { id: '2026-12-14', short: 'Mon 14', full: 'Mon, 14 Dec', subtitle: 'Week Start',  maxSlots: 24, closed: false },
        { id: '2026-12-15', short: 'Tue 15', full: 'Tue, 15 Dec', subtitle: 'Midweek',     maxSlots: 32, closed: false },
        { id: '2026-12-16', short: 'Wed 16', full: 'Wed, 16 Dec', subtitle: 'Midweek',     maxSlots: 36, closed: false },
        { id: '2026-12-17', short: 'Thu 17', full: 'Thu, 17 Dec', subtitle: 'Pre-Weekend', maxSlots: 44, closed: false },
        { id: '2026-12-18', short: 'Fri 18', full: 'Fri, 18 Dec', subtitle: 'Busy Day',    maxSlots: 48, closed: false },
        { id: '2026-12-19', short: 'Sat 19', full: 'Sat, 19 Dec', subtitle: 'Main PO',     maxSlots: 56, closed: false },
        { id: '2026-12-20', short: 'Sun 20', full: 'Sun, 20 Dec', subtitle: 'Weekend',     maxSlots: 44, closed: false }
      ]
    },
    {
      id: 'BATCH-202612-W51',
      title: 'Pre-Christmas Full-Week Hampers & Bread PO',
      status: 'OPEN',
      cutoff: '2026-12-20T21:00',
      notes: 'Full-week Pre-Christmas batch (Mon–Sun) prioritizing Mix Box hampers, Cheese Loaf, and Chocolate Babka.',
      days: [
        { id: '2026-12-21', short: 'Mon 21', full: 'Mon, 21 Dec', subtitle: 'Week Start',  maxSlots: 28, closed: false },
        { id: '2026-12-22', short: 'Tue 22', full: 'Tue, 22 Dec', subtitle: 'Midweek',     maxSlots: 36, closed: false },
        { id: '2026-12-23', short: 'Wed 23', full: 'Wed, 23 Dec', subtitle: 'Midweek',     maxSlots: 40, closed: false },
        { id: '2026-12-24', short: 'Thu 24', full: 'Thu, 24 Dec', subtitle: 'Eve Prep',    maxSlots: 48, closed: false },
        { id: '2026-12-25', short: 'Fri 25', full: 'Fri, 25 Dec', subtitle: 'Holiday PO',  maxSlots: 56, closed: false },
        { id: '2026-12-26', short: 'Sat 26', full: 'Sat, 26 Dec', subtitle: 'Main PO',     maxSlots: 60, closed: false },
        { id: '2026-12-27', short: 'Sun 27', full: 'Sun, 27 Dec', subtitle: 'Weekend',     maxSlots: 48, closed: false }
      ]
    }
  ];

  // Synthetic, clearly fictional demo orders across both batches
  const INITIAL_ORDERS = [
    // --- BATCH-202612-W50: Unscheduled Queue (dayId: null) ---
    {
      code: 'DBG-20261215-0101',
      batchId: 'BATCH-202612-W50',
      dayId: null,
      orderDate: '2026-12-15',
      customer: 'Arif Pratama',
      customerType: 'direct customer',
      channel: 'Webapp PO',
      wa: '+62 812-0000-0101',
      fulfillment: 'GoSend Instant',
      stage: 'verify_qris',
      uniqueCode: 24,
      preferred: 'Fri or Sat',
      notes: 'Demo QRIS receipt uploaded. Prefers earliest morning bake slot.',
      items: [
        { productId: 'rs-mixbox', qty: 1 },
        { productId: 'art-sourdough', qty: 1 }
      ]
    },
    {
      code: 'DBG-20261215-0102',
      batchId: 'BATCH-202612-W50',
      dayId: null,
      orderDate: '2026-12-15',
      customer: 'Dewi Kartika',
      customerType: 'Reseller',
      channel: 'Reseller PO',
      wa: '+62 812-0000-0102',
      fulfillment: 'Pickup (10:00)',
      stage: 'queued',
      uniqueCode: 41,
      preferred: 'Tue or Wed',
      notes: 'Demo reseller request: separate sleeves labeled per flavor.',
      items: [
        { productId: 'rs-chococrunch', qty: 6 },
        { productId: 'rs-cheese', qty: 6 }
      ]
    },
    {
      code: 'DBG-20261215-0103',
      batchId: 'BATCH-202612-W50',
      dayId: null,
      orderDate: '2026-12-15',
      customer: 'Naufal Hakim',
      customerType: 'direct customer',
      channel: 'WhatsApp',
      wa: '+62 812-0000-0103',
      fulfillment: 'GrabExpress',
      stage: 'verify_qris',
      uniqueCode: 67,
      preferred: 'Any open day',
      notes: 'Demo order for family brunch.',
      items: [
        { productId: 'loaf-cheese', qty: 2 },
        { productId: 'art-saltbread', qty: 2 }
      ]
    },

    // --- BATCH-202612-W50: Mon 14 (Week Start) ---
    {
      code: 'DBG-20261214-0115',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-14',
      orderDate: '2026-12-12',
      customer: 'Rizky Pratama',
      customerType: 'direct customer',
      channel: 'Webapp PO',
      wa: '+62 812-0000-0115',
      fulfillment: 'Pickup (10:00)',
      stage: 'ready',
      uniqueCode: 12,
      preferred: 'Mon 14',
      notes: 'Monday starter pack for office pantry.',
      items: [
        { productId: 'rs-butter', qty: 6 },
        { productId: 'loaf-shokupan', qty: 2 }
      ]
    },

    // --- BATCH-202612-W50: Tue 15 (Midweek) ---
    {
      code: 'DBG-20261215-0116',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-15',
      orderDate: '2026-12-12',
      customer: 'Lestari Putri',
      customerType: 'Reseller',
      channel: 'Reseller PO',
      wa: '+62 812-0000-0116',
      fulfillment: 'GrabExpress',
      stage: 'ready',
      uniqueCode: 18,
      preferred: 'Tue 15',
      notes: 'Midweek cafe stock refill.',
      items: [
        { productId: 'rs-mixbox', qty: 2 },
        { productId: 'rs-mocca', qty: 4 }
      ]
    },
    {
      code: 'DBG-20261215-0117',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-15',
      orderDate: '2026-12-13',
      customer: 'Fadhil Akbar',
      customerType: 'direct customer',
      channel: 'WhatsApp',
      wa: '+62 812-0000-0117',
      fulfillment: 'GoSend Instant',
      stage: 'baking',
      uniqueCode: 29,
      preferred: 'Tue 15',
      notes: 'Include extra napkins.',
      items: [
        { productId: 'art-saltbread', qty: 4 },
        { productId: 'loaf-cheese', qty: 1 }
      ]
    },

    // --- BATCH-202612-W50: Wed 16 (Midweek) ---
    {
      code: 'DBG-20261216-0118',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-16',
      orderDate: '2026-12-13',
      customer: 'Melati Wijaya',
      customerType: 'direct customer',
      channel: 'Instagram',
      wa: '+62 812-0000-0118',
      fulfillment: 'Pickup (13:00)',
      stage: 'prep',
      uniqueCode: 34,
      preferred: 'Wed 16',
      notes: 'Midweek sourdough + babka combo.',
      items: [
        { productId: 'art-sourdough', qty: 2 },
        { productId: 'art-babka', qty: 2 }
      ]
    },
    {
      code: 'DBG-20261216-0119',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-16',
      orderDate: '2026-12-14',
      customer: 'Aldi Kurniawan',
      customerType: 'direct customer',
      channel: 'Webapp PO',
      wa: '+62 812-0000-0119',
      fulfillment: 'GoSend Instant',
      stage: 'queued',
      uniqueCode: 61,
      preferred: 'Wed 16',
      notes: 'Team meeting snack box.',
      items: [
        { productId: 'rs-cheese', qty: 6 },
        { productId: 'rs-sarikaya', qty: 4 }
      ]
    },

    // --- BATCH-202612-W50: Thu 17 (Prep Day) ---
    {
      code: 'DBG-20261217-0104',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-17',
      orderDate: '2026-12-13',
      customer: 'Sari Wulandari',
      customerType: 'direct customer',
      channel: 'Webapp PO',
      wa: '+62 812-0000-0104',
      fulfillment: 'Pickup (09:30)',
      stage: 'ready',
      uniqueCode: 14,
      preferred: 'Thu 17',
      notes: 'Packed and ready for morning counter pickup.',
      items: [
        { productId: 'rs-butter', qty: 6 },
        { productId: 'loaf-shokupan', qty: 2 }
      ]
    },
    {
      code: 'DBG-20261217-0105',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-17',
      orderDate: '2026-12-13',
      customer: 'Reza Firmansyah',
      customerType: 'direct customer',
      channel: 'Instagram',
      wa: '+62 812-0000-0105',
      fulfillment: 'GoSend Instant',
      stage: 'baking',
      uniqueCode: 32,
      preferred: 'Thu 17',
      notes: 'Leave parcel at office lobby desk.',
      items: [
        { productId: 'rs-smokedbeef', qty: 6 },
        { productId: 'art-babka', qty: 2 }
      ]
    },
    {
      code: 'DBG-20261217-0106',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-17',
      orderDate: '2026-12-14',
      customer: 'Tania Kusuma',
      customerType: 'direct customer',
      channel: 'WhatsApp',
      wa: '+62 812-0000-0106',
      fulfillment: 'Pickup (12:00)',
      stage: 'prep',
      uniqueCode: 55,
      preferred: 'Thu 17',
      notes: 'Slice Shokupan thick (6 slices).',
      items: [
        { productId: 'loaf-cheese', qty: 2 },
        { productId: 'rs-sarikaya', qty: 4 }
      ]
    },

    // --- BATCH-202612-W50: Fri 18 (Busy Day) ---
    {
      code: 'DBG-20261218-0107',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-18',
      orderDate: '2026-12-13',
      customer: 'Kezia Natalia',
      customerType: 'Reseller',
      channel: 'Reseller PO',
      wa: '+62 812-0000-0107',
      fulfillment: 'GrabExpress',
      stage: 'prep',
      uniqueCode: 19,
      preferred: 'Fri 18',
      notes: 'Reseller morning drop — 3 Mix Boxes + Smoked Beef.',
      items: [
        { productId: 'rs-mixbox', qty: 3 },
        { productId: 'rs-smokedbeef', qty: 4 }
      ]
    },
    {
      code: 'DBG-20261218-0108',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-18',
      orderDate: '2026-12-14',
      customer: 'Putra Ramadhan',
      customerType: 'direct customer',
      channel: 'Webapp PO',
      wa: '+62 812-0000-0108',
      fulfillment: 'Pickup (11:00)',
      stage: 'queued',
      uniqueCode: 28,
      preferred: 'Fri 18',
      notes: 'Office Friday coffee pairing.',
      items: [
        { productId: 'art-sourdough', qty: 2 },
        { productId: 'art-saltbread', qty: 4 }
      ]
    },
    {
      code: 'DBG-20261218-0109',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-18',
      orderDate: '2026-12-14',
      customer: 'Winda Permatasari',
      customerType: 'direct customer',
      channel: 'WhatsApp',
      wa: '+62 812-0000-0109',
      fulfillment: 'GoSend Instant',
      stage: 'queued',
      uniqueCode: 73,
      preferred: 'Fri 18',
      notes: '',
      items: [
        { productId: 'rs-chococrunch', qty: 6 },
        { productId: 'rs-mocca', qty: 4 }
      ]
    },

    // --- BATCH-202612-W50: Sat 19 (Main PO — High Load) ---
    {
      code: 'DBG-20261219-0110',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-19',
      orderDate: '2026-12-13',
      customer: 'Ilham Saputra',
      customerType: 'Reseller',
      channel: 'Reseller PO',
      wa: '+62 812-0000-0110',
      fulfillment: 'Pickup (09:00)',
      stage: 'queued',
      uniqueCode: 88,
      preferred: 'Sat 19',
      notes: 'Community bazaar booth allocation.',
      items: [
        { productId: 'rs-mixbox', qty: 4 },
        { productId: 'rs-cheese', qty: 6 }
      ]
    },
    {
      code: 'DBG-20261219-0111',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-19',
      orderDate: '2026-12-14',
      customer: 'Cinta Larasati',
      customerType: 'direct customer',
      channel: 'Webapp PO',
      wa: '+62 812-0000-0111',
      fulfillment: 'GoSend Instant',
      stage: 'queued',
      uniqueCode: 16,
      preferred: 'Sat 19',
      notes: 'Family gathering box.',
      items: [
        { productId: 'loaf-cheese', qty: 3 },
        { productId: 'art-babka', qty: 2 }
      ]
    },
    {
      code: 'DBG-20261219-0112',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-19',
      orderDate: '2026-12-15',
      customer: 'Bagas Nugraha',
      customerType: 'direct customer',
      channel: 'Instagram',
      wa: '+62 812-0000-0112',
      fulfillment: 'GrabExpress',
      stage: 'verify_qris',
      uniqueCode: 94,
      preferred: 'Sat 19',
      notes: 'QRIS transfer proof pending check.',
      items: [
        { productId: 'rs-butter', qty: 6 },
        { productId: 'rs-chococrunch', qty: 6 }
      ]
    },

    // --- BATCH-202612-W50: Sun 20 (Weekend) ---
    {
      code: 'DBG-20261220-0113',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-20',
      orderDate: '2026-12-14',
      customer: 'Hana Salsabila',
      customerType: 'direct customer',
      channel: 'Webapp PO',
      wa: '+62 812-0000-0113',
      fulfillment: 'Pickup (10:30)',
      stage: 'queued',
      uniqueCode: 45,
      preferred: 'Sun 20',
      notes: 'Include sourdough reheating card.',
      items: [
        { productId: 'art-sourdough', qty: 2 },
        { productId: 'art-babka', qty: 2 }
      ]
    },
    {
      code: 'DBG-20261220-0114',
      batchId: 'BATCH-202612-W50',
      dayId: '2026-12-20',
      orderDate: '2026-12-15',
      customer: 'Davin Wijaya',
      customerType: 'direct customer',
      channel: 'WhatsApp',
      wa: '+62 812-0000-0114',
      fulfillment: 'Pickup (12:30)',
      stage: 'verify_qris',
      uniqueCode: 51,
      preferred: 'Sun 20',
      notes: 'QRIS receipt sent via WA.',
      items: [
        { productId: 'rs-mixbox', qty: 1 },
        { productId: 'rs-smokedbeef', qty: 4 }
      ]
    },

    // --- BATCH-202612-W51: Early Pre-Christmas Orders ---
    {
      code: 'DBG-20261224-0201',
      batchId: 'BATCH-202612-W51',
      dayId: null,
      orderDate: '2026-12-15',
      customer: 'Laras Puspita',
      customerType: 'direct customer',
      channel: 'Webapp PO',
      wa: '+62 812-0000-0201',
      fulfillment: 'Pickup (10:00)',
      stage: 'verify_qris',
      uniqueCode: 22,
      preferred: 'Thu 24',
      notes: 'Christmas Eve family dessert boxes.',
      items: [
        { productId: 'rs-mixbox', qty: 2 },
        { productId: 'art-babka', qty: 2 }
      ]
    },
    {
      code: 'DBG-20261224-0202',
      batchId: 'BATCH-202612-W51',
      dayId: '2026-12-24',
      orderDate: '2026-12-15',
      customer: 'Eko Susanto',
      customerType: 'Reseller',
      channel: 'Reseller PO',
      wa: '+62 812-0000-0202',
      fulfillment: 'GrabExpress',
      stage: 'queued',
      uniqueCode: 37,
      preferred: 'Thu 24',
      notes: 'Gift ribbon request on Mix Boxes.',
      items: [
        { productId: 'rs-mixbox', qty: 4 },
        { productId: 'loaf-cheese', qty: 4 }
      ]
    },
    {
      code: 'DBG-20261225-0203',
      batchId: 'BATCH-202612-W51',
      dayId: '2026-12-25',
      orderDate: '2026-12-15',
      customer: 'Sinta Maharani',
      customerType: 'direct customer',
      channel: 'WhatsApp',
      wa: '+62 812-0000-0203',
      fulfillment: 'GoSend Instant',
      stage: 'queued',
      uniqueCode: 64,
      preferred: 'Fri 25',
      notes: 'Holiday brunch loaf & salt bread.',
      items: [
        { productId: 'art-sourdough', qty: 2 },
        { productId: 'art-saltbread', qty: 4 }
      ]
    }
  ];

  const SAMPLE_CUSTOMERS = [
    'Nadine Putri', 'Bima Santosa', 'Clara Devina', 'Rian Prasetyo',
    'Mila Anggraini', 'Yusuf Maulana', 'Gita Permata', 'Andra Kusumo'
  ];

  const SAMPLE_CHANNELS = ['Webapp PO', 'WhatsApp', 'Instagram', 'Reseller PO'];
  const SAMPLE_FULFILLMENTS = ['Pickup (09:30)', 'Pickup (13:00)', 'GoSend Instant', 'GrabExpress'];

  // Fictional demo staff roster & sample rates (zero real PII or real wages)
  const STAFF = [
    { id: 'baker', name: 'Baker (Lead)', role: 'Head Baker',        isLead: true,  rate: 0,     defaultOngkos: 0 },
    { id: 'sari',  name: 'Sari (Demo)',  role: 'Kitchen Assistant', isLead: false, rate: 12000, defaultOngkos: 20000 },
    { id: 'rani',  name: 'Rani (Demo)',  role: 'Kitchen Assistant', isLead: false, rate: 12000, defaultOngkos: 25000 },
    { id: 'dina',  name: 'Dina (Demo)',  role: 'Packing & Filling', isLead: false, rate: 10000, defaultOngkos: 15000 }
  ];

  // Calibrated so W50 Sat 19 (54.5u) starts Short 1.3h and Thu 17 (32.2u) starts Tight
  const INITIAL_SHIFTS = [
    // --- BATCH-202612-W50 (Mon 14 - Sun 20) ---
    { id: 'sh-01', batchId: 'BATCH-202612-W50', dayId: '2026-12-14', staffId: 'baker', start: '07:00', end: '13:00', ongkos: 0,     status: 'Worked',  notes: 'Monday starter & dough prep' },
    { id: 'sh-02', batchId: 'BATCH-202612-W50', dayId: '2026-12-15', staffId: 'baker', start: '07:00', end: '14:00', ongkos: 0,     status: 'Worked',  notes: 'Midweek bake' },
    { id: 'sh-03', batchId: 'BATCH-202612-W50', dayId: '2026-12-15', staffId: 'sari',  start: '09:00', end: '13:00', ongkos: 20000, status: 'Worked',  notes: 'Roti Sisir filling & sleeve pack' },
    { id: 'sh-04', batchId: 'BATCH-202612-W50', dayId: '2026-12-16', staffId: 'baker', start: '07:00', end: '14:00', ongkos: 0,     status: 'Worked',  notes: 'Sourdough & babka batch' },
    { id: 'sh-05', batchId: 'BATCH-202612-W50', dayId: '2026-12-16', staffId: 'rani',  start: '09:00', end: '13:00', ongkos: 25000, status: 'Worked',  notes: 'Cheese & sarikaya prep' },
    { id: 'sh-06', batchId: 'BATCH-202612-W50', dayId: '2026-12-17', staffId: 'baker', start: '07:00', end: '13:00', ongkos: 0,     status: 'Planned', notes: 'Pre-weekend prep' },
    { id: 'sh-07', batchId: 'BATCH-202612-W50', dayId: '2026-12-17', staffId: 'sari',  start: '09:00', end: '13:00', ongkos: 20000, status: 'Planned', notes: 'Shokupan & filling prep' },
    { id: 'sh-08', batchId: 'BATCH-202612-W50', dayId: '2026-12-18', staffId: 'baker', start: '06:30', end: '14:30', ongkos: 0,     status: 'Planned', notes: 'Busy Friday bake' },
    { id: 'sh-09', batchId: 'BATCH-202612-W50', dayId: '2026-12-18', staffId: 'sari',  start: '08:00', end: '13:00', ongkos: 20000, status: 'Planned', notes: 'Mix box assembly' },
    { id: 'sh-10', batchId: 'BATCH-202612-W50', dayId: '2026-12-18', staffId: 'dina',  start: '10:00', end: '13:00', ongkos: 15000, status: 'Planned', notes: 'Courier dispatch & labels' },
    { id: 'sh-11', batchId: 'BATCH-202612-W50', dayId: '2026-12-19', staffId: 'baker', start: '06:00', end: '15:00', ongkos: 0,     status: 'Planned', notes: 'Main Saturday PO bake' },
    { id: 'sh-12', batchId: 'BATCH-202612-W50', dayId: '2026-12-19', staffId: 'sari',  start: '08:00', end: '13:00', ongkos: 20000, status: 'Planned', notes: 'Pulang diantar' },
    { id: 'sh-13', batchId: 'BATCH-202612-W50', dayId: '2026-12-20', staffId: 'baker', start: '07:00', end: '13:00', ongkos: 0,     status: 'Planned', notes: 'Weekend bake' },
    { id: 'sh-14', batchId: 'BATCH-202612-W50', dayId: '2026-12-20', staffId: 'dina',  start: '09:30', end: '12:30', ongkos: 15000, status: 'Planned', notes: 'Counter pickup & labels' },

    // --- BATCH-202612-W51 (Early Planned Shifts) ---
    { id: 'sh-15', batchId: 'BATCH-202612-W51', dayId: '2026-12-24', staffId: 'baker', start: '06:00', end: '15:00', ongkos: 0,     status: 'Planned', notes: 'Christmas Eve prep & hampers' },
    { id: 'sh-16', batchId: 'BATCH-202612-W51', dayId: '2026-12-24', staffId: 'sari',  start: '08:00', end: '14:00', ongkos: 20000, status: 'Planned', notes: 'Mix box ribbon & labels' },
    { id: 'sh-17', batchId: 'BATCH-202612-W51', dayId: '2026-12-25', staffId: 'baker', start: '07:00', end: '13:00', ongkos: 0,     status: 'Planned', notes: 'Holiday morning bake' }
  ];

  const Defaults = {
    STAGES,
    MATERIALS,
    PRODUCTS,
    INITIAL_BATCHES,
    INITIAL_ORDERS,
    STAFF,
    INITIAL_SHIFTS,
    SAMPLE_CUSTOMERS,
    SAMPLE_CHANNELS,
    SAMPLE_FULFILLMENTS
  };

  global.DizzPlanner = global.DizzPlanner || {};
  global.DizzPlanner.Defaults = Defaults;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Defaults;
  }
})(typeof window !== 'undefined' ? window : globalThis);
