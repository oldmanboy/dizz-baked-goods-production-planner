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
    buildBatchOrdersCsv
  };

  global.DizzPlanner = global.DizzPlanner || {};
  global.DizzPlanner.Engine = Engine;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Engine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
