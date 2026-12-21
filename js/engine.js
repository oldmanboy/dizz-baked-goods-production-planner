// =============================================================================
// Dizz Baked Goods — Production Planner Pure Domain Engine
// =============================================================================
// Pure functions for slot math, BOM calculation, kitchen prep aggregation,
// spreadsheet injection defense, and CSV/WhatsApp exports.
// Usable in both browser (window.DizzPlanner.Engine) and Node tests.

(function (global) {
  'use strict';

  function escHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatIDR(amount) {
    const num = Math.round(Number(amount) || 0);
    if (num < 0) return '-Rp ' + Math.abs(num).toLocaleString('id-ID');
    return 'Rp ' + num.toLocaleString('id-ID');
  }

  function formatMatQty(mat, rawQty) {
    const qty = Number(rawQty) || 0;
    if (!mat || mat.div === 1) {
      return Math.round(qty).toLocaleString('id-ID') + ' ' + (mat ? mat.displayUnit : '');
    }
    const scaled = qty / mat.div;
    const formatted = scaled >= 10 ? scaled.toFixed(1) : scaled.toFixed(2);
    return formatted + ' ' + mat.displayUnit;
  }

  // Exact spreadsheet formula-injection defense aligned with dizz-baked-goods-webapp
  function sanitizeForSpreadsheet(value) {
    if (value === null || value === undefined) return '';
    const trimmed = String(value).trim();
    if (!trimmed) return '';
    const dangerousPrefixes = ['=', '+', '-', '@', '\t', '\r'];
    if (dangerousPrefixes.some(prefix => trimmed.startsWith(prefix))) {
      return "'" + trimmed;
    }
    return trimmed;
  }

  function toProductMap(products) {
    if (products && !Array.isArray(products)) return products;
    const map = Object.create(null);
    for (const p of products || []) {
      map[p.id] = p;
    }
    return map;
  }

  function calcOrder(order, productsOrMap) {
    const productMap = toProductMap(productsOrMap);
    let pcs = 0;
    let slots = 0;
    let subtotal = 0;
    let doughTrays = 0;

    for (const line of order.items || []) {
      const p = productMap[line.productId];
      if (!p) continue;
      const qty = Math.max(0, Number(line.qty) || 0);
      pcs += qty;
      slots += qty * (Number(p.slots) || 0);
      subtotal += qty * (Number(p.price) || 0);
      const traySize = Number(p.traySize) || 1;
      doughTrays += qty / traySize;
    }

    const uniqueCode = Number(order.uniqueCode) || 0;
    return {
      pcs,
      slots: Math.round(slots * 100) / 100,
      subtotal,
      total: subtotal + uniqueCode,
      doughTrays: Math.round(doughTrays * 100) / 100
    };
  }

  function getBatchOrders(orders, batchId) {
    return (orders || []).filter(o => o.batchId === batchId);
  }

  function getLoadTone(pct, closed) {
    if (closed) return 'closed';
    if (pct > 100) return 'berry';
    if (pct >= 80) return 'amber';
    return 'sage';
  }

  function getDayStats(day, orders, productsOrMap) {
    const productMap = toProductMap(productsOrMap);
    const dayOrders = (orders || []).filter(o => o.dayId === day.id);
    let usedSlots = 0;
    let totalPcs = 0;
    let totalRevenue = 0;

    for (const o of dayOrders) {
      const stats = calcOrder(o, productMap);
      usedSlots += stats.slots;
      totalPcs += stats.pcs;
      totalRevenue += stats.total;
    }

    usedSlots = Math.round(usedSlots * 100) / 100;
    const maxSlots = Math.max(0, Number(day.maxSlots) || 0);
    const freeSlots = Math.max(0, Math.round((maxSlots - usedSlots) * 100) / 100);
    const pct = maxSlots > 0 ? Math.round((usedSlots / maxSlots) * 100) : (usedSlots > 0 ? 100 : 0);
    const isOver = usedSlots > maxSlots;

    return {
      day,
      orders: dayOrders,
      usedSlots,
      maxSlots,
      freeSlots,
      pct,
      totalPcs,
      totalRevenue,
      isOver,
      loadTone: getLoadTone(pct, Boolean(day.closed))
    };
  }

  function chooseAutoSlotDay(order, days, batchOrders, productsOrMap) {
    const productMap = toProductMap(productsOrMap);
    const openDays = (days || []).filter(d => !d.closed);
    const candidates = openDays.length > 0 ? openDays : (days || []);
    if (candidates.length === 0) return null;

    const needed = calcOrder(order, productMap).slots;
    for (const day of candidates) {
      const st = getDayStats(day, batchOrders, productMap);
      if (st.freeSlots >= needed) {
        return day;
      }
    }

    // Fallback: pick least loaded candidate day
    const sorted = [...candidates].sort((a, b) => {
      const sa = getDayStats(a, batchOrders, productMap);
      const sb = getDayStats(b, batchOrders, productMap);
      return sa.pct - sb.pct;
    });
    return sorted[0];
  }

  function calcBomForOrders(orders, productsOrMap, materials) {
    const productMap = toProductMap(productsOrMap);
    const totalsByMatId = Object.create(null);

    for (const m of materials || []) {
      totalsByMatId[m.id] = 0;
    }

    for (const order of orders || []) {
      for (const line of order.items || []) {
        const product = productMap[line.productId];
        if (!product || !product.bom) continue;
        const qty = Math.max(0, Number(line.qty) || 0);
        for (const [matId, perUnit] of Object.entries(product.bom)) {
          totalsByMatId[matId] = (totalsByMatId[matId] || 0) + (Number(perUnit) || 0) * qty;
        }
      }
    }

    let totalEstCost = 0;
    let totalRestockCost = 0;
    const rows = [];
    const shortages = [];

    for (const mat of materials || []) {
      const needed = totalsByMatId[mat.id] || 0;
      const stock = Math.max(0, Number(mat.stock) || 0);
      const delta = stock - needed;
      const isShort = delta < 0;
      const isLow = !isShort && stock > 0 && needed > 0 && (needed / stock) >= 0.8;
      const estCost = (needed / mat.div) * mat.costPerDisplay;
      const missing = isShort ? Math.abs(delta) : 0;
      const buyCost = isShort ? (missing / mat.div) * mat.costPerDisplay : 0;
      const pctUsed = stock > 0 ? Math.min(100, Math.round((needed / stock) * 100)) : (needed > 0 ? 100 : 0);

      totalEstCost += estCost;
      if (isShort) {
        totalRestockCost += buyCost;
        shortages.push({ mat, needed, stock, missing, buyCost });
      }

      rows.push({
        mat,
        needed,
        stock,
        delta,
        isShort,
        isLow,
        missing,
        estCost,
        buyCost,
        pctUsed
      });
    }

    return {
      totalsByMatId,
      rows,
      shortages,
      totalEstCost: Math.round(totalEstCost),
      totalRestockCost: Math.round(totalRestockCost)
    };
  }

  function calcProductMixMatrix(days, orders, products) {
    return (products || []).map(product => {
      const byDay = Object.create(null);
      let totalQty = 0;

      for (const day of days || []) {
        const dayQty = (orders || [])
          .filter(o => o.dayId === day.id)
          .reduce((sum, o) => {
            const lineSum = (o.items || [])
              .filter(i => i.productId === product.id)
              .reduce((s, i) => s + (Number(i.qty) || 0), 0);
            return sum + lineSum;
          }, 0);
        byDay[day.id] = dayQty;
        totalQty += dayQty;
      }

      const traySize = Number(product.traySize) || 1;
      const estTrays = totalQty > 0 ? Math.ceil(totalQty / traySize) : 0;
      return { product, byDay, totalQty, estTrays };
    });
  }

  function calcKitchenPrepSheet(orders, productsOrMap) {
    const productMap = toProductMap(productsOrMap);
    const doughMap = Object.create(null);
    const fillingMap = Object.create(null);
    let totalPieces = 0;
    let totalDoughUnits = 0;
    let totalSlots = 0;

    for (const order of orders || []) {
      for (const line of order.items || []) {
        const product = productMap[line.productId];
        if (!product) continue;
        const qty = Math.max(0, Number(line.qty) || 0);
        if (qty === 0) continue;

        totalPieces += qty;
        totalSlots += qty * (Number(product.slots) || 0);

        const unitsPerItem = Number(product.doughUnits) || 1;
        const doughUnits = qty * unitsPerItem;
        totalDoughUnits += doughUnits;

        const doughKey = product.doughGroup || product.line || 'Standard Dough';
        if (!doughMap[doughKey]) {
          doughMap[doughKey] = {
            name: doughKey,
            units: 0,
            orderItems: 0,
            trays: 0,
            products: Object.create(null)
          };
        }
        doughMap[doughKey].units += doughUnits;
        doughMap[doughKey].orderItems += qty;
        doughMap[doughKey].products[product.short || product.name] =
          (doughMap[doughKey].products[product.short || product.name] || 0) + qty;

        const fillingKey = product.fillingGroup || 'Standard';
        if (!fillingMap[fillingKey]) {
          fillingMap[fillingKey] = {
            name: fillingKey,
            qty: 0,
            line: product.line,
            products: Object.create(null)
          };
        }
        fillingMap[fillingKey].qty += qty;
        fillingMap[fillingKey].products[product.short || product.name] =
          (fillingMap[fillingKey].products[product.short || product.name] || 0) + qty;
      }
    }

    const baseDoughs = Object.values(doughMap).map(d => {
      const unitsPerTray = d.name.includes('Roti Sisir') ? 6 : (d.name.includes('Salt') ? 6 : 2);
      return {
        ...d,
        estTrays: Math.ceil(d.units / unitsPerTray),
        unitsPerTray
      };
    });

    const fillings = Object.values(fillingMap).sort((a, b) => b.qty - a.qty);

    return {
      orderCount: (orders || []).length,
      totalPieces,
      totalDoughUnits,
      totalSlots: Math.round(totalSlots * 100) / 100,
      baseDoughs,
      fillings
    };
  }

  function buildOrderWhatsAppText(order, day, productsOrMap) {
    const productMap = toProductMap(productsOrMap);
    const stats = calcOrder(order, productMap);
    const dayLabel = day ? `${day.full} (${day.subtitle})` : 'Unscheduled Queue (TBD)';
    const lines = (order.items || [])
      .map(i => {
        const p = productMap[i.productId];
        return `• ${i.qty}x ${p ? p.name : i.productId} (${formatIDR((p ? p.price : 0) * i.qty)})`;
      })
      .join('\n');

    return [
      `*Dizz Baked Goods — Order Confirmation*`,
      `Order Code: ${order.code}`,
      `Customer: ${order.customer} (${order.customerType || 'direct customer'})`,
      `Bake Day: ${dayLabel}`,
      `Fulfillment: ${order.fulfillment}`,
      ``,
      `*Items (${stats.pcs} pcs · ${stats.slots.toFixed(1)} oven slots):*`,
      lines,
      ``,
      `Subtotal: ${formatIDR(stats.subtotal)}`,
      `Unique Code: +${order.uniqueCode || 0}`,
      `*Total Transfer: ${formatIDR(stats.total)}*`,
      order.notes ? `Notes: ${order.notes}` : ''
    ].filter(Boolean).join('\n');
  }

  function buildRestockWhatsAppText(shortages, scopeLabel) {
    if (!shortages || shortages.length === 0) {
      return `*Dizz Baked Goods — Kitchen Stock Check (${scopeLabel})*\nAll required BOM ingredients are stocked.`;
    }
    const items = shortages
      .map(s => `• ${s.mat.name}: Buy ${formatMatQty(s.mat, s.missing)} (~${formatIDR(s.buyCost)})`)
      .join('\n');
    const total = shortages.reduce((sum, s) => sum + s.buyCost, 0);
    return [
      `*Dizz Baked Goods — Purchase / Restock Alert*`,
      `Scope: ${scopeLabel}`,
      ``,
      items,
      ``,
      `*Estimated Restock Total: ${formatIDR(total)}*`
    ].join('\n');
  }

  function csvCell(val) {
    const safe = sanitizeForSpreadsheet(val);
    const str = String(safe);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function buildBatchOrdersCsv(batch, orders, productsOrMap) {
    const productMap = toProductMap(productsOrMap);
    const dayMap = Object.create(null);
    for (const d of (batch && batch.days) || []) {
      dayMap[d.id] = d;
    }

    const headers = [
      'Batch ID',
      'Order Code',
      'Order Date',
      'Bake Day',
      'Customer Name',
      'Customer Type',
      'Channel',
      'Product Line',
      'Item Variant',
      'Qty',
      'Unit Price',
      'Line Total',
      'Oven Slots',
      'Kitchen Stage',
      'Fulfillment',
      'Notes'
    ];

    const rows = [headers.map(csvCell).join(',')];

    for (const order of orders || []) {
      const dayLabel = order.dayId && dayMap[order.dayId] ? dayMap[order.dayId].id : 'UNSCHEDULED';
      for (const item of order.items || []) {
        const p = productMap[item.productId];
        const qty = Number(item.qty) || 0;
        const unitPrice = p ? p.price : 0;
        const lineTotal = unitPrice * qty;
        const lineSlots = p ? (p.slots * qty).toFixed(1) : '0';
        const row = [
          order.batchId || (batch ? batch.id : ''),
          order.code,
          order.orderDate || '',
          dayLabel,
          order.customer,
          order.customerType || 'direct customer',
          order.channel || 'Webapp PO',
          p ? p.line : '',
          p ? p.name : item.productId,
          qty,
          unitPrice,
          lineTotal,
          lineSlots,
          order.stage,
          order.fulfillment,
          order.notes || ''
        ];
        rows.push(row.map(csvCell).join(','));
      }
    }

    return rows.join('\n');
  }

  function toStaffMap(staffOrMap) {
    if (staffOrMap && !Array.isArray(staffOrMap)) return staffOrMap;
    const map = Object.create(null);
    for (const s of staffOrMap || []) {
      map[s.id] = s;
    }
    return map;
  }

  function calcShiftHours(start, end) {
    if (!start || !end) return 0;
    const [sh, sm] = String(start).split(':').map(Number);
    const [eh, em] = String(end).split(':').map(Number);
    if (!Number.isFinite(sh) || !Number.isFinite(sm) || !Number.isFinite(eh) || !Number.isFinite(em)) {
      return 0;
    }
    let mins = (eh * 60 + em) - (sh * 60 + sm);
    if (mins < 0) mins += 24 * 60;
    return Math.round((mins / 60) * 100) / 100;
  }

  function calcShiftPay(shift, staffOrMap) {
    const staffMap = toStaffMap(staffOrMap);
    const member = staffMap[shift.staffId];
    const hrs = calcShiftHours(shift.start, shift.end);
    const rate = member && !member.isLead ? Math.max(0, Number(member.rate) || 0) : 0;
    const wage = Math.round(hrs * rate);
    const ongkos = Math.max(0, Number(shift.ongkos) || 0);
    return {
      hrs,
      rate,
      wage,
      ongkos,
      total: wage + ongkos
    };
  }

  function getBatchShifts(shifts, batchId) {
    return (shifts || []).filter(s => s.batchId === batchId);
  }

  function getDayLaborStats(day, daySlotStats, batchShifts, staffOrMap, recHoursPerSlot) {
    const staffMap = toStaffMap(staffOrMap);
    const recRate = Number(recHoursPerSlot) > 0 ? Number(recHoursPerSlot) : 0.28;
    const dayShifts = (batchShifts || []).filter(s => s.dayId === day.id);

    let totalHours = 0;
    let loggedHours = 0;
    let plannedHours = 0;
    let assistantHours = 0;
    let laborCost = 0;
    const distinctStaff = new Set();

    for (const sh of dayShifts) {
      const pay = calcShiftPay(sh, staffMap);
      totalHours += pay.hrs;
      laborCost += pay.total;
      if (sh.status === 'Worked') loggedHours += pay.hrs;
      else plannedHours += pay.hrs;

      const member = staffMap[sh.staffId];
      if (member && !member.isLead) {
        assistantHours += pay.hrs;
      }
      if (sh.staffId) distinctStaff.add(sh.staffId);
    }

    totalHours = Math.round(totalHours * 10) / 10;
    loggedHours = Math.round(loggedHours * 10) / 10;
    plannedHours = Math.round(plannedHours * 10) / 10;
    assistantHours = Math.round(assistantHours * 10) / 10;

    const usedSlots = daySlotStats ? (Number(daySlotStats.usedSlots) || 0) : 0;
    const recHours = day.closed ? 0 : Math.round(usedSlots * recRate * 10) / 10;
    const hoursDelta = Math.round((totalHours - recHours) * 10) / 10;

    let coverageTone = 'sage';
    let coverageLabel = 'Covered';
    if (day.closed) {
      coverageTone = 'closed';
      coverageLabel = 'Off';
    } else if (recHours <= 0) {
      coverageTone = 'sage';
      coverageLabel = 'Idle';
    } else if (hoursDelta < 0) {
      coverageTone = 'berry';
      coverageLabel = `Short ${Math.abs(hoursDelta).toFixed(1)}h`;
    } else if (hoursDelta <= 1.5) {
      coverageTone = 'amber';
      coverageLabel = 'Tight';
    }

    return {
      day,
      shifts: dayShifts,
      staffCount: distinctStaff.size,
      totalHours,
      loggedHours,
      plannedHours,
      assistantHours,
      laborCost: Math.round(laborCost),
      recHours,
      hoursDelta,
      coverageTone,
      coverageLabel
    };
  }

  function calcBatchEconomics(batchOrders, batchShifts, productsOrMap, materials, staffOrMap) {
    const productMap = toProductMap(productsOrMap);
    const staffMap = toStaffMap(staffOrMap);
    const scheduled = (batchOrders || []).filter(o => Boolean(o.dayId));

    let grossRevenue = 0;
    let totalSlots = 0;
    for (const o of scheduled) {
      const stats = calcOrder(o, productMap);
      grossRevenue += stats.total;
      totalSlots += stats.slots;
    }

    const bom = calcBomForOrders(scheduled, productMap, materials);

    let laborCost = 0;
    let totalHours = 0;
    let loggedHours = 0;
    for (const sh of batchShifts || []) {
      const pay = calcShiftPay(sh, staffMap);
      laborCost += pay.total;
      totalHours += pay.hrs;
      if (sh.status === 'Worked') loggedHours += pay.hrs;
    }

    totalHours = Math.round(totalHours * 10) / 10;
    loggedHours = Math.round(loggedHours * 10) / 10;
    totalSlots = Math.round(totalSlots * 100) / 100;
    const bomCost = bom.totalEstCost;
    laborCost = Math.round(laborCost);

    return {
      grossRevenue: Math.round(grossRevenue),
      bomCost,
      laborCost,
      estMargin: Math.round(grossRevenue - bomCost - laborCost),
      totalHours,
      loggedHours,
      totalSlots
    };
  }

  function buildTimesheetCsv(batch, batchShifts, staffOrMap, includeRates) {
    const staffMap = toStaffMap(staffOrMap);
    const dayMap = Object.create(null);
    for (const d of (batch && batch.days) || []) {
      dayMap[d.id] = d;
    }

    const headers = includeRates
      ? ['Batch ID', 'Tanggal', 'Nama', 'Role', 'Start Time', 'End Time', 'Total Hours', 'Fee/Hour', 'Ongkos', 'Wage Fee', 'Total Fee', 'Status', 'Notes']
      : ['Batch ID', 'Tanggal', 'Nama', 'Role', 'Start Time', 'End Time', 'Total Hours', 'Status', 'Notes'];

    const rows = [headers.map(csvCell).join(',')];

    for (const sh of batchShifts || []) {
      const member = staffMap[sh.staffId];
      const pay = calcShiftPay(sh, staffMap);
      const dayLabel = dayMap[sh.dayId] ? dayMap[sh.dayId].id : (sh.dayId || '');
      const baseCols = [
        sh.batchId || (batch ? batch.id : ''),
        dayLabel,
        member ? member.name : sh.staffId,
        member ? member.role : '',
        sh.start || '',
        sh.end || '',
        pay.hrs.toFixed(2)
      ];
      const fullCols = includeRates
        ? [...baseCols, pay.rate, pay.ongkos, pay.wage, pay.total, sh.status || 'Planned', sh.notes || '']
        : [...baseCols, sh.status || 'Planned', sh.notes || ''];
      rows.push(fullCols.map(csvCell).join(','));
    }

    return rows.join('\n');
  }

  function buildStaffingWhatsAppText(batch, dayLaborList, staffOrMap) {
    const staffMap = toStaffMap(staffOrMap);
    const lines = (dayLaborList || []).map(dl => {
      if (dl.day.closed) return `• ${dl.day.short}: Off / Closed`;
      const roster = dl.shifts.length > 0
        ? dl.shifts.map(sh => {
            const m = staffMap[sh.staffId];
            return `${m ? m.name.split(' ')[0] : sh.staffId} (${sh.start}-${sh.end})`;
          }).join(', ')
        : 'No shifts scheduled';
      return `• ${dl.day.short} [${dl.coverageLabel}, ${dl.totalHours.toFixed(1)}/${dl.recHours.toFixed(1)}h]: ${roster}`;
    });

    return [
      `*Dizz Baked Goods — Weekly Team Schedule*`,
      `Batch: ${batch.id} (${batch.title})`,
      ``,
      ...lines
    ].join('\n');
  }

  function mapSheetPayloadToState(apiPayload, defaults, prevUi) {
    const p = (apiPayload && apiPayload.planner) || {};
    const ui = prevUi || {};
    const defProducts = (defaults && defaults.PRODUCTS) || [];
    const defByName = Object.create(null);
    for (const dp of defProducts) {
      defByName[dp.name.toLowerCase()] = dp;
    }

    // 1. Batches from Planner Batches & Slots
    const batchMap = Object.create(null);
    for (const r of p.plannerBatches || []) {
      if (!r.batchId || !r.dayId) continue;
      if (!batchMap[r.batchId]) {
        batchMap[r.batchId] = {
          id: r.batchId,
          title: r.title || r.batchId,
          status: r.status || 'OPEN',
          cutoff: r.cutoff || '',
          notes: r.notes || '',
          days: []
        };
      }
      batchMap[r.batchId].days.push({
        id: r.dayId,
        short: r.dayShort || r.dayId.slice(5),
        full: r.dayFull || r.dayId,
        subtitle: r.subtitle || '',
        maxSlots: Number(r.maxSlots) || 48,
        closed: Boolean(r.closed)
      });
    }
    const batches = Object.values(batchMap);
    for (const b of batches) {
      b.days.sort((a, bDay) => a.id.localeCompare(bDay.id));
    }
    const finalBatches = batches.length > 0
      ? batches
      : JSON.parse(JSON.stringify((defaults && defaults.INITIAL_BATCHES) || []));
    const activeBatch = finalBatches.find(b => b.id === ui.activeBatchId) || finalBatches[0];

    // 2. Price lookup from Master Data + Products from Planner Product Specs
    const priceByVariant = Object.create(null);
    for (const md of p.masterData || []) {
      const key = String(md.itemVariant || '').trim().toLowerCase();
      if (key && !priceByVariant[key]) {
        priceByVariant[key] = {
          directPrice: Number(md.directPrice) || 0,
          resellerPrice: Number(md.resellerPrice) || 0,
          productLine: md.productLine || ''
        };
      }
    }

    const products = [];
    const prodByVariant = Object.create(null);
    const specsSource = (p.plannerSpecs && p.plannerSpecs.length > 0)
      ? p.plannerSpecs
      : Array.from(Object.entries(priceByVariant)).map(([k, v]) => ({
          itemVariant: k,
          productLine: v.productLine,
          slots: k.includes('ongkos') ? 0 : 1,
          traySize: 6,
          doughUnits: 1,
          doughGroup: v.productLine || 'Standard Dough',
          fillingGroup: k,
          bomJson: '{}'
        }));

    for (let i = 0; i < specsSource.length; i++) {
      const sp = specsSource[i];
      const vName = String(sp.itemVariant || '').trim();
      if (!vName) continue;
      const lower = vName.toLowerCase();
      const baseDef = defByName[lower];
      const mdPrice = priceByVariant[lower];
      let parsedBom = {};
      try {
        const rawBom = sp.bomJson ? JSON.parse(sp.bomJson) : {};
        if (rawBom && typeof rawBom === 'object' && Object.keys(rawBom).length > 0) {
          parsedBom = rawBom;
        } else if (baseDef && baseDef.bom) {
          parsedBom = { ...baseDef.bom };
        }
      } catch (_err) {
        parsedBom = baseDef && baseDef.bom ? { ...baseDef.bom } : {};
      }

      const inf = inferLoafSpec(vName, sp.productLine || (baseDef ? baseDef.line : ''));
      const prod = {
        id: baseDef ? baseDef.id : `sku-${i + 1}`,
        name: baseDef ? baseDef.name : vName,
        short: baseDef ? baseDef.short : vName.replace(/^Roti Sisir\s+/i, ''),
        line: sp.productLine || (baseDef ? baseDef.line : 'Bakery'),
        price: (mdPrice && mdPrice.directPrice) || (baseDef ? baseDef.price : 0),
        slots: Number(sp.slots ?? (baseDef ? baseDef.slots : 1)) || 0,
        traySize: Number(sp.traySize) || (baseDef ? baseDef.traySize : 1),
        doughUnits: Number(sp.doughUnits ?? (baseDef ? baseDef.doughUnits : 1)) || 0,
        doughGroup: sp.doughGroup || (baseDef ? baseDef.doughGroup : 'Standard Dough'),
        fillingGroup: sp.fillingGroup || (baseDef ? baseDef.fillingGroup : vName),
        loafGroup: sp.loafGroup || inf.loafGroup,
        slicesPerLoaf: sp.slicesPerLoaf !== undefined && sp.slicesPerLoaf !== '' ? (Number(sp.slicesPerLoaf) || 0) : inf.slicesPerLoaf,
        proofMins: sp.proofMins ?? null,
        bakeMins: sp.bakeMins ?? null,
        bom: parsedBom
      };
      products.push(prod);
      prodByVariant[lower] = prod;
    }
    const finalProducts = products.length > 0
      ? products
      : JSON.parse(JSON.stringify(defProducts));

    // 3. Queue overrides keyed by orderKey
    const queueMap = Object.create(null);
    for (const q of p.plannerQueue || []) {
      if (q.orderKey) queueMap[q.orderKey] = q;
    }

    // 4. Group Daily Orders rows into Orders, applying Planner Order Queue overrides
    const dayToBatchId = Object.create(null);
    for (const b of finalBatches) {
      for (const d of b.days) {
        dayToBatchId[d.id] = b.id;
      }
    }

    const orderMap = Object.create(null);
    const seenQueueKeys = Object.create(null);
    let seq = 1;
    for (const row of p.dailyOrders || []) {
      const cust = String(row.customerName || '').trim();
      const variant = String(row.itemVariant || '').trim();
      if (!cust || !variant) continue;
      const rowStatus = String(row.status || '').trim().toLowerCase();
      if ((p.hasStatusColumn || rowStatus) && rowStatus !== 'queue' && rowStatus !== 'processed') {
        continue;
      }
      const dDate = row.deliveryDate || row.orderDate || '';
      const ch = row.channel || 'Webapp PO';
      const orderKey = `${dDate}|${cust}|${ch}`;
      const prod = prodByVariant[variant.toLowerCase()];
      const prodId = prod ? prod.id : variant;
      const qty = Math.max(1, Number(row.qty) || 1);

      if (!orderMap[orderKey]) {
        const qOverride = queueMap[orderKey];
        seenQueueKeys[orderKey] = true;
        const assignedDayId = qOverride ? (qOverride.assignedDayId || null) : (dayToBatchId[dDate] ? dDate : null);
        const batchId = assignedDayId
          ? ((qOverride && qOverride.batchId) || dayToBatchId[assignedDayId] || dayToBatchId[dDate] || activeBatch.id)
          : null;
        orderMap[orderKey] = {
          code: orderKey,
          orderKey,
          batchId,
          dayId: assignedDayId,
          orderDate: row.orderDate || dDate,
          customer: cust,
          customerType: row.customerType || 'direct customer',
          channel: ch,
          wa: '',
          fulfillment: (qOverride && qOverride.fulfillment) || 'Pickup',
          stage: rowStatus === 'processed' ? 'prep' : 'queued',
          sheetStatus: rowStatus || 'queue',
          uniqueCode: 0,
          preferred: dDate || 'Queue',
          notes: (qOverride && qOverride.notes) || row.notes || '',
          items: []
        };
        seq++;
      }
      const existingLine = orderMap[orderKey].items.find(it => it.productId === prodId);
      if (existingLine) existingLine.qty += qty;
      else orderMap[orderKey].items.push({ productId: prodId, qty });
    }

    // Include planner-only orders saved in Planner Order Queue
    for (const q of p.plannerQueue || []) {
      if (seenQueueKeys[q.orderKey] || !q.itemsJson) continue;
      try {
        const items = JSON.parse(q.itemsJson);
        if (!Array.isArray(items) || items.length === 0) continue;
        const assignedDayId = q.assignedDayId || null;
        orderMap[q.orderKey] = {
          code: q.orderKey,
          orderKey: q.orderKey,
          batchId: assignedDayId ? (q.batchId || dayToBatchId[assignedDayId] || activeBatch.id) : null,
          dayId: assignedDayId,
          orderDate: (q.updatedAt || '').slice(0, 10),
          customer: q.customerName || 'Planner Order',
          customerType: 'direct customer',
          channel: 'Planner',
          wa: '',
          fulfillment: q.fulfillment || 'Pickup',
          stage: 'queued',
          uniqueCode: 0,
          preferred: q.assignedDayId || 'Queue',
          notes: q.notes || '',
          items
        };
      } catch (_err) {
        // Skip malformed itemsJson
      }
    }

    const materials = (p.plannerMaterials && p.plannerMaterials.length > 0)
      ? p.plannerMaterials
      : JSON.parse(JSON.stringify((defaults && defaults.MATERIALS) || []));

    const staff = (p.plannerTeam && p.plannerTeam.length > 0)
      ? p.plannerTeam
      : JSON.parse(JSON.stringify((defaults && defaults.STAFF) || []));

    const shifts = Array.isArray(p.plannerShifts) ? p.plannerShifts : [];

    return {
      schemaVersion: 3,
      activeTab: ui.activeTab || 'slots',
      activeBatchId: activeBatch ? activeBatch.id : '',
      lineFilter: ui.lineFilter || 'ALL',
      kitchenDay: ui.kitchenDay || 'ALL',
      kitchenStage: ui.kitchenStage || 'ALL',
      kitchenView: ui.kitchenView || 'board',
      search: ui.search || '',
      bomScope: ui.bomScope || 'ALL_SCHEDULED',
      bomCategory: ui.bomCategory || 'ALL',
      bomIncludeQueue: Boolean(ui.bomIncludeQueue),
      laborDay: ui.laborDay || 'ALL',
      laborStaff: ui.laborStaff || 'ALL',
      ownerView: apiPayload && apiPayload.role === 'owner',
      recHoursPerSlot: ui.recHoursPerSlot || 0.28,
      checkedPrepIds: ui.checkedPrepIds || [],
      nextSeq: 200 + seq,
      nextShiftSeq: 20 + shifts.length,
      batches: finalBatches,
      orders: Object.values(orderMap),
      materials,
      products: finalProducts,
      staff,
      shifts
    };
  }

  function inferLoafSpec(name, line) {
    const n = String(name || '').toLowerCase();
    const l = String(line || '').toLowerCase();
    if (n.includes('ongkos') || l.includes('ongkos')) {
      return { loafGroup: 'None', slicesPerLoaf: 0, bakeSession: 'None' };
    }
    if (n.includes('smoked beef')) {
      return { loafGroup: 'RS-SMOKED-BEEF', slicesPerLoaf: 5, bakeSession: 'ROTI-SISIR' };
    }
    if (n.includes('mix box') || n.includes('bundle')) {
      return { loafGroup: 'RS-SWEET', slicesPerLoaf: 6, bakeSession: 'ROTI-SISIR', isMixParent: true };
    }
    if (n.includes('shokupan') || l.includes('shokupan')) {
      return { loafGroup: 'SHOKUPAN', slicesPerLoaf: 1, bakeSession: 'BREAD-LOAF' };
    }
    if (n.includes('cheese loaf') || l.includes('cheese loaf')) {
      return { loafGroup: 'CHEESE-LOAF', slicesPerLoaf: 1, bakeSession: 'BREAD-LOAF' };
    }
    if (l.includes('hampers') || n.includes('hampers') || l.includes('snack')) {
      const grp = String(name || line || 'HAMPERS');
      return { loafGroup: grp, slicesPerLoaf: 1, bakeSession: grp };
    }
    if (l.includes('roti sisir') || n.includes('roti sisir') || n.includes('paket mix -')) {
      return { loafGroup: 'RS-SWEET', slicesPerLoaf: 6, bakeSession: 'ROTI-SISIR' };
    }
    const other = String(name || line || 'OTHER');
    return { loafGroup: other, slicesPerLoaf: 1, bakeSession: other };
  }

  function resolveBakeSession_(group, fallbackSession) {
    const g = String(group || '').toUpperCase();
    if (g === 'RS-SWEET' || g === 'RS-SMOKED-BEEF') return 'ROTI-SISIR';
    if (g === 'SHOKUPAN' || g === 'CHEESE-LOAF') return 'BREAD-LOAF';
    return fallbackSession || group || 'OTHER';
  }

  function calcDayLoafPlan(orders, productsOrMap, opts) {
    const productMap = toProductMap(productsOrMap);
    const tinsPerTray = Math.max(1, Number(opts && opts.tinsPerTray) || 5);
    const traysPerRound = Math.max(1, Number(opts && opts.traysPerRound) || 2);
    const maxRoundsPerDay = Math.max(1, Number(opts && opts.maxRoundsPerDay) || 5);
    const groupMap = Object.create(null);

    for (const order of orders || []) {
      const items = order.items || [];
      const hasMixBreakdown = items.some(line => {
        const p = productMap[line.productId];
        const pName = p ? String(p.name || '') : String(line.productId || '');
        return /^paket mix\s*-/i.test(pName.trim());
      });

      for (const line of items) {
        const p = productMap[line.productId];
        if (!p) continue;
        const qty = Math.max(0, Number(line.qty) || 0);
        if (qty === 0) continue;

        const name = String(p.name || line.productId);
        const lower = name.toLowerCase();
        const isMixParent = lower.includes('mix box') || lower.includes('bundle');
        if (isMixParent && hasMixBreakdown) continue; // Breakdown rows already count real slices

        const inf = inferLoafSpec(name, p.line);
        let group = p.loafGroup || inf.loafGroup;
        let slicesPerLoaf = (p.slicesPerLoaf !== undefined && p.slicesPerLoaf !== null && p.slicesPerLoaf !== '')
          ? Number(p.slicesPerLoaf)
          : inf.slicesPerLoaf;
        let bakeSession = resolveBakeSession_(group, inf.bakeSession);
        let units = qty;
        let assumedMix = false;

        if (isMixParent) {
          group = 'RS-SWEET';
          slicesPerLoaf = 6;
          bakeSession = 'ROTI-SISIR';
          units = qty * 6;
          assumedMix = true;
        } else if (/isi\s*2\s*pcs/i.test(lower)) {
          units = qty * 2;
        }

        if (!group || group === 'None' || slicesPerLoaf <= 0) continue;

        if (!groupMap[group]) {
          groupMap[group] = {
            group,
            bakeSession,
            slicesPerLoaf,
            orderedUnits: 0,
            loaves: 0,
            spareSlices: 0,
            hasAssumedMix: false
          };
        }
        groupMap[group].orderedUnits += units;
        if (assumedMix) groupMap[group].hasAssumedMix = true;
      }
    }

    const groups = Object.values(groupMap).map(g => {
      const loaves = Math.ceil(g.orderedUnits / g.slicesPerLoaf);
      const spareSlices = loaves * g.slicesPerLoaf - g.orderedUnits;
      return { ...g, loaves, spareSlices };
    }).sort((a, b) => b.loaves - a.loaves || a.group.localeCompare(b.group));

    // Separate baking sessions: ROTI-SISIR and BREAD-LOAF cannot share a tray or oven round
    const sessionMap = Object.create(null);
    for (const g of groups) {
      const key = g.bakeSession || 'OTHER';
      if (!sessionMap[key]) {
        sessionMap[key] = { session: key, loaves: 0, traysNeeded: 0, ovenRounds: 0 };
      }
      sessionMap[key].loaves += g.loaves;
    }

    const sessions = Object.values(sessionMap).map(s => {
      const traysNeeded = s.loaves > 0 ? Math.ceil(s.loaves / tinsPerTray) : 0;
      const ovenRounds = traysNeeded > 0 ? Math.ceil(traysNeeded / traysPerRound) : 0;
      return { ...s, traysNeeded, ovenRounds };
    }).sort((a, b) => b.loaves - a.loaves || a.session.localeCompare(b.session));

    const totalLoaves = groups.reduce((s, g) => s + g.loaves, 0);
    const totalSpareSlices = groups.reduce((s, g) => s + g.spareSlices, 0);
    const traysNeeded = sessions.reduce((s, sess) => s + sess.traysNeeded, 0);
    const ovenRounds = sessions.reduce((s, sess) => s + sess.ovenRounds, 0);
    const freeRounds = Math.max(0, maxRoundsPerDay - ovenRounds);
    const overRounds = Math.max(0, ovenRounds - maxRoundsPerDay);
    const roundsPct = Math.round((ovenRounds / maxRoundsPerDay) * 100);
    const isOverRounds = ovenRounds > maxRoundsPerDay;

    return {
      tinsPerTray,
      traysPerRound,
      maxRoundsPerDay,
      groups,
      sessions,
      totalLoaves,
      totalSpareSlices,
      traysNeeded,
      ovenRounds,
      freeRounds,
      overRounds,
      roundsPct,
      isOverRounds
    };
  }

  function isPastDay(dayId, todayIso) {
    if (!dayId || !/^\d{4}-\d{2}-\d{2}$/.test(String(dayId))) return false;
    const ref = todayIso && /^\d{4}-\d{2}-\d{2}$/.test(String(todayIso))
      ? String(todayIso)
      : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    return String(dayId) < ref;
  }

  const Engine = {
    escHtml,
    formatIDR,
    formatMatQty,
    sanitizeForSpreadsheet,
    toProductMap,
    calcOrder,
    getBatchOrders,
    getLoadTone,
    getDayStats,
    chooseAutoSlotDay,
    calcBomForOrders,
    calcProductMixMatrix,
    calcKitchenPrepSheet,
    buildOrderWhatsAppText,
    buildRestockWhatsAppText,
    buildBatchOrdersCsv,
    toStaffMap,
    calcShiftHours,
    calcShiftPay,
    getBatchShifts,
    getDayLaborStats,
    calcBatchEconomics,
    buildTimesheetCsv,
    buildStaffingWhatsAppText,
    mapSheetPayloadToState,
    inferLoafSpec,
    calcDayLoafPlan,
    isPastDay
  };

  global.DizzPlanner = global.DizzPlanner || {};
  global.DizzPlanner.Engine = Engine;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Engine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
