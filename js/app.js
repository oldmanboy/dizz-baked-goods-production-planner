// =============================================================================
// Dizz Baked Goods — Production Planner Application Controller
// =============================================================================

(function () {
  'use strict';

  const CONFIG = window.DIZZ_PLANNER_CONFIG || {};
  const Defaults = window.DizzPlanner.Defaults;
  const Engine = window.DizzPlanner.Engine;
  const store = window.DizzPlanner.createStore(Defaults, CONFIG);

  let state = store.load();
  let activeOrderCode = null;
  let editingRecipeProductId = null;
  let editingShiftId = null;
  let openRecipeIds = new Set();
  let batchModalMode = 'create'; // 'create' | 'edit'
  let draggedOrderCode = null;
  let lastDragEndTs = 0;

  // Ephemeral state for New Order modal
  let draftOrderItems = [];
  let draftUniqueCode = 27;

  // Live Google Sheet session (passcode kept only in sessionStorage)
  const SESSION_PASS_KEY = 'dizz_planner_sheet_pass';
  let liveSession = {
    connected: false,
    passcode: '',
    role: 'staff',
    syncedAt: null
  };

  function persist() {
    if (!liveSession.connected) {
      store.save(state);
    }
  }

  function pushSheetAction(action, data) {
    if (!liveSession.connected || !CONFIG.APPS_SCRIPT_URL) return;
    store.postSheetAction(CONFIG.APPS_SCRIPT_URL, liveSession.passcode, action, data).catch(err => {
      toast(`Sheet sync warning: ${err.message}`, 'error');
    });
  }

  async function syncFromSheet(passcode) {
    const apiPayload = await store.fetchLiveSheet(CONFIG.APPS_SCRIPT_URL, passcode);
    liveSession = {
      connected: true,
      passcode,
      role: apiPayload.role === 'owner' ? 'owner' : 'staff',
      syncedAt: apiPayload.syncedAt || new Date().toISOString()
    };
    try {
      if (window.sessionStorage) window.sessionStorage.setItem(SESSION_PASS_KEY, passcode);
    } catch (_err) {
      // Ignore storage errors
    }
    state = Engine.mapSheetPayloadToState(apiPayload, Defaults, state);
    render();
    return apiPayload;
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function toast(msg, type) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    while (container.children.length >= 3) {
      container.firstElementChild.remove();
    }
    const item = document.createElement('div');
    item.className = 'toast-item' + (type === 'error' ? ' is-error' : '');
    item.setAttribute('role', type === 'error' ? 'alert' : 'status');
    item.textContent = msg;
    container.appendChild(item);
    setTimeout(() => item.remove(), 3400);
  }

  function getActiveBatch() {
    let b = state.batches.find(x => x.id === state.activeBatchId);
    if (!b && state.batches.length > 0) {
      b = state.batches[0];
      state.activeBatchId = b.id;
    }
    return b;
  }

  function getProductMap() {
    return Engine.toProductMap(state.products);
  }

  function getStageMap() {
    const map = Object.create(null);
    for (const s of Defaults.STAGES) map[s.id] = s;
    return map;
  }

  function getMaterialMap() {
    const map = Object.create(null);
    for (const m of state.materials) map[m.id] = m;
    return map;
  }

  function getStaffMap() {
    return Engine.toStaffMap(state.staff);
  }

  function statusTone(status) {
    if (status === 'OPEN') return 'sage';
    if (status === 'IN_PRODUCTION') return 'amber';
    if (status === 'LOCKED') return 'berry';
    return 'caramel';
  }

  function formatCutoff(iso) {
    if (!iso) return 'Not set';
    const raw = String(iso).trim();
    const isoMatch = raw.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
    if (isoMatch) return `${isoMatch[1]} ${isoMatch[2]} WIB`;
    const dt = new Date(raw);
    if (!isNaN(dt.getTime())) {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).formatToParts(dt);
      const get = t => (parts.find(p => p.type === t) || {}).value || '';
      return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')} WIB`;
    }
    return raw.replace(/\s*GMT[^\s]*.*$/i, '').trim();
  }

  function copyTextToClipboard(text, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => toast(okMsg),
        () => fallbackCopy(text, okMsg)
      );
    } else {
      fallbackCopy(text, okMsg);
    }
  }

  function fallbackCopy(text, okMsg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast(okMsg);
    } catch (_err) {
      toast('Copy failed — please copy manually.', 'error');
    }
    ta.remove();
  }

  function downloadBlob(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  // --- Actions ---
  function setActiveBatch(batchId) {
    if (!state.batches.some(b => b.id === batchId)) return;
    state.activeBatchId = batchId;
    state.kitchenDay = 'ALL';
    state.bomScope = 'ALL_SCHEDULED';
    state.laborDay = 'ALL';
    persist();
    render();
    const b = getActiveBatch();
    toast(`Switched active batch to ${b.id}`);
  }

  function assignOrderToDay(code, dayId) {
    const batch = getActiveBatch();
    const order = state.orders.find(o => o.code === code);
    if (!order) return;

    if (batch.status === 'LOCKED') {
      toast('Batch is LOCKED. Unlock it in Batches & Materials to reschedule orders.', 'error');
      return;
    }

    if (dayId) {
      const targetDay = batch.days.find(d => d.id === dayId);
      if (targetDay && targetDay.closed) {
        toast(`${targetDay.short} is marked Closed. Re-open it in Slot Limits first.`, 'error');
        return;
      }
    }

    order.dayId = dayId || null;
    order.batchId = order.dayId ? batch.id : null;
    order.sheetStatus = order.dayId ? 'processed' : 'queue';
    persist();
    if (liveSession.connected) {
      pushSheetAction('upsert_order_slot', {
        orderKey: order.orderKey || order.code,
        batchId: order.batchId || '',
        assignedDayId: order.dayId || '',
        customerName: order.customer || '',
        fulfillment: order.fulfillment || '',
        itemsJson: order.channel === 'Planner' ? JSON.stringify(order.items || []) : '',
        notes: order.notes || '',
        status: order.dayId ? 'Processed' : 'Queue'
      });
    }

    if (dayId) {
      const batchOrders = Engine.getBatchOrders(state.orders, batch.id);
      const day = batch.days.find(d => d.id === dayId);
      const st = Engine.getDayStats(day, batchOrders, getProductMap());
      toast(`${order.customer} slotted to ${day.short} (${st.pct}% load)`);
    } else {
      toast(`${order.customer} moved back to Unscheduled Queue`);
    }

    render();
    if (activeOrderCode === code) openOrderModal(code);
  }

  function autoSlotOrder(code) {
    const batch = getActiveBatch();
    if (batch.status === 'LOCKED') {
      toast('Batch is LOCKED. Unlock it before auto-slotting.', 'error');
      return;
    }
    const order = state.orders.find(o => o.code === code);
    if (!order) return;
    const batchOrders = Engine.getBatchOrders(state.orders, batch.id);
    const chosen = Engine.chooseAutoSlotDay(order, batch.days, batchOrders, getProductMap());
    if (!chosen) {
      toast('No bake days available in this batch.', 'error');
      return;
    }
    assignOrderToDay(code, chosen.id);
  }

  function autoSlotAll() {
    const batch = getActiveBatch();
    if (batch.status === 'LOCKED') {
      toast('Batch is LOCKED. Unlock it before auto-slotting.', 'error');
      return;
    }
    const productMap = getProductMap();
    const unscheduled = state.orders.filter(o => !o.dayId);
    if (unscheduled.length === 0) {
      toast('No unscheduled orders waiting in the queue.');
      return;
    }

    let slotted = 0;
    for (const order of unscheduled) {
      const currentBatchOrders = Engine.getBatchOrders(state.orders, batch.id);
      const chosen = Engine.chooseAutoSlotDay(order, batch.days, currentBatchOrders, productMap);
      if (chosen) {
        order.dayId = chosen.id;
        order.batchId = batch.id;
        order.sheetStatus = 'processed';
        slotted++;
        if (liveSession.connected) {
          pushSheetAction('upsert_order_slot', {
            orderKey: order.orderKey || order.code,
            batchId: batch.id,
            assignedDayId: order.dayId,
            customerName: order.customer || '',
            fulfillment: order.fulfillment || '',
            itemsJson: order.channel === 'Planner' ? JSON.stringify(order.items || []) : '',
            notes: order.notes || '',
            status: 'Processed'
          });
        }
      }
    }

    persist();
    toast(`Auto-slotted ${slotted} order(s) across ${batch.id}`);
    render();
  }

  function moveOrderStage(code, targetStageId) {
    const order = state.orders.find(o => o.code === code);
    if (!order) return;
    const stageMap = getStageMap();
    if (!stageMap[targetStageId]) return;
    order.stage = targetStageId;
    persist();
    toast(`${order.customer} -> ${stageMap[targetStageId].label}`);
    render();
    if (activeOrderCode === code) openOrderModal(code);
  }

  function stepOrderStage(code, delta) {
    const order = state.orders.find(o => o.code === code);
    if (!order) return;
    const idx = Defaults.STAGES.findIndex(s => s.id === order.stage);
    const nextIdx = idx + delta;
    if (nextIdx >= 0 && nextIdx < Defaults.STAGES.length) {
      moveOrderStage(code, Defaults.STAGES[nextIdx].id);
    }
  }

  function deleteOrder(code) {
    const idx = state.orders.findIndex(o => o.code === code);
    if (idx === -1) return;
    const [removed] = state.orders.splice(idx, 1);
    activeOrderCode = null;
    closeModal('orderModal');
    persist();
    toast(`Removed demo order ${removed.code}`);
    render();
  }

  function simulateIncomingOrder() {
    const batch = getActiveBatch();
    const products = state.products;
    const p1 = products[Math.floor(Math.random() * products.length)];
    let p2 = products[Math.floor(Math.random() * products.length)];
    if (products.length > 1) {
      while (p2.id === p1.id) {
        p2 = products[Math.floor(Math.random() * products.length)];
      }
    }

    const seq = String(state.nextSeq++).padStart(4, '0');
    const codeDay = (batch.days[0] && batch.days[0].id.replace(/-/g, '')) || '20261215';
    const isReseller = Math.random() < 0.25;
    const newOrder = {
      code: `DBG-${codeDay}-${seq}`,
      batchId: null,
      dayId: null,
      orderDate: new Date().toISOString().slice(0, 10),
      customer: Defaults.SAMPLE_CUSTOMERS[Math.floor(Math.random() * Defaults.SAMPLE_CUSTOMERS.length)],
      customerType: isReseller ? 'Reseller' : 'direct customer',
      channel: isReseller ? 'Reseller PO' : Defaults.SAMPLE_CHANNELS[Math.floor(Math.random() * 3)],
      wa: `+62 812-0000-${seq}`,
      fulfillment: Defaults.SAMPLE_FULFILLMENTS[Math.floor(Math.random() * Defaults.SAMPLE_FULFILLMENTS.length)],
      stage: Math.random() < 0.65 ? 'verify_qris' : 'queued',
      uniqueCode: 11 + Math.floor(Math.random() * 88),
      preferred: batch.days[0] ? `Any (${batch.days[0].short.split(' ')[0]}–${batch.days[batch.days.length - 1].short.split(' ')[0]})` : 'Earliest open',
      notes: 'Simulated demo Pre-Order added to Incoming Queue.',
      items: [
        { productId: p1.id, qty: p1.line === 'Roti Sisir' && p1.id !== 'rs-mixbox' ? 2 + Math.floor(Math.random() * 5) : 1 + Math.floor(Math.random() * 2) },
        { productId: p2.id, qty: p2.line === 'Roti Sisir' && p2.id !== 'rs-mixbox' ? 2 + Math.floor(Math.random() * 4) : 1 + Math.floor(Math.random() * 2) }
      ]
    };

    state.orders.unshift(newOrder);
    persist();
    const stats = Engine.calcOrder(newOrder, getProductMap());
    toast(`Simulated ${newOrder.customer} (+${stats.slots.toFixed(1)} slots) in ${batch.id}`);
    render();
  }

  // --- Header, Tabs & KPI Rendering ---
  function renderHeader() {
    const select = document.getElementById('headerBatchSelect');
    select.innerHTML = state.batches.map(b => {
      const selected = b.id === state.activeBatchId ? 'selected' : '';
      return `<option value="${Engine.escHtml(b.id)}" ${selected}>${Engine.escHtml(b.id)} (${Engine.escHtml(b.status)})</option>`;
    }).join('');

    const syncBtn = document.getElementById('btnSheetSync');
    const syncLbl = document.getElementById('btnSheetSyncLabel');
    if (syncBtn && syncLbl) {
      if (liveSession.connected) {
        syncBtn.className = liveSession.role === 'owner' ? 'btn btn-soft btn-sm' : 'btn btn-amber btn-sm';
        syncLbl.textContent = liveSession.role === 'owner' ? 'Live Sheet (Owner)' : 'Live Sheet (Staff)';
      } else {
        syncBtn.className = 'btn btn-soft btn-sm';
        syncLbl.textContent = 'Demo Mode';
      }
    }
  }

  function renderKpis() {
    const batch = getActiveBatch();
    const productMap = getProductMap();
    const batchOrders = Engine.getBatchOrders(state.orders, batch.id);
    const unscheduled = state.orders.filter(o => !o.dayId);
    const scheduled = batchOrders.filter(o => Boolean(o.dayId));
    const activeWip = scheduled.filter(o => o.stage === 'prep' || o.stage === 'baking');

    const totalUsedSlots = scheduled.reduce((s, o) => s + Engine.calcOrder(o, productMap).slots, 0);
    const totalMaxSlots = batch.days.reduce((s, d) => s + (d.closed ? 0 : d.maxSlots), 0);
    const openDayCount = batch.days.filter(d => !d.closed).length;
    const batchPct = totalMaxSlots > 0 ? Math.round((totalUsedSlots / totalMaxSlots) * 100) : 0;

    const bomResult = Engine.calcBomForOrders(scheduled, productMap, state.materials);
    const unschedSlots = unscheduled.reduce((s, o) => s + Engine.calcOrder(o, productMap).slots, 0);
    const wipPcs = activeWip.reduce((s, o) => s + Engine.calcOrder(o, productMap).pcs, 0);

    const batchShifts = Engine.getBatchShifts(state.shifts, batch.id);
    const staffMap = getStaffMap();
    const dayLabors = batch.days.map(d => {
      const slotSt = Engine.getDayStats(d, batchOrders, productMap);
      return Engine.getDayLaborStats(d, slotSt, batchShifts, staffMap, state.recHoursPerSlot);
    });
    const understaffedCount = dayLabors.filter(dl => !dl.day.closed && dl.hoursDelta < 0).length;

    // Nav badges
    document.getElementById('navQueueBadge').textContent = String(unscheduled.length);
    document.getElementById('navKitchenBadge').textContent = String(scheduled.length);
    document.getElementById('navShortageBadge').textContent = String(bomResult.shortages.length);
    const laborBadge = document.getElementById('navLaborBadge');
    const laborTabBtn = document.getElementById('tab-labor');
    if (laborBadge) {
      laborBadge.textContent = understaffedCount > 0 ? `${understaffedCount} short` : String(batchShifts.length);
    }
    if (laborTabBtn) {
      laborTabBtn.title = understaffedCount > 0
        ? `${understaffedCount} understaffed bake day(s) in ${batch.id}`
        : `${batchShifts.length} shifts scheduled in ${batch.id}`;
    }

    const cards = [
      {
        title: 'Incoming Queue (Unscheduled)',
        value: String(unscheduled.length),
        unit: 'orders waiting',
        sub: `${unschedSlots.toFixed(1)} oven slots to assign`,
        dot: unscheduled.length > 0 ? 'dot-amber' : 'dot-sage',
        goto: 'slots'
      },
      {
        title: 'Kitchen WIP (Prep / Bake)',
        value: String(activeWip.length),
        unit: 'active orders',
        sub: `${wipPcs} pcs in dough, oven, or filling`,
        dot: 'dot-caramel',
        goto: 'kitchen'
      },
      {
        title: 'Batch Slot Load',
        value: `${batchPct}%`,
        unit: `${totalUsedSlots.toFixed(1)} / ${totalMaxSlots} slots`,
        sub: `${scheduled.length} scheduled across ${openDayCount}/${batch.days.length} open days`,
        dot: `dot-${Engine.getLoadTone(batchPct, false)}`,
        goto: 'slots'
      },
      {
        title: 'BOM Material Shortages',
        value: String(bomResult.shortages.length),
        unit: bomResult.shortages.length === 1 ? 'ingredient short' : 'ingredients short',
        sub: bomResult.shortages.length > 0
          ? `Buy: ${bomResult.shortages.slice(0, 2).map(s => s.mat.name.split(' ')[0]).join(', ')} (${Engine.formatIDR(bomResult.totalRestockCost)})`
          : 'All scheduled batches covered by stock',
        dot: bomResult.shortages.length > 0 ? 'dot-berry' : 'dot-sage',
        goto: 'bom'
      }
    ];

    const grid = document.getElementById('kpiGrid');
    grid.innerHTML = cards.map(c => `
      <button type="button" data-goto="${c.goto}" class="bakery-card kpi-card">
        <div class="kpi-top">
          <span class="kpi-label">${Engine.escHtml(c.title)}</span>
          <span class="kpi-dot ${c.dot}" aria-hidden="true"></span>
        </div>
        <div class="kpi-value-row">
          <span class="kpi-value tabular-nums">${Engine.escHtml(c.value)}</span>
          <span class="kpi-unit">${Engine.escHtml(c.unit)}</span>
        </div>
        <div class="kpi-sub">${Engine.escHtml(c.sub)}</div>
      </button>
    `).join('');
  }

  function renderTabs() {
    const views = ['slots', 'kitchen', 'bom', 'labor'];
    document.querySelectorAll('.nav-pill[data-tab]').forEach(btn => {
      const active = btn.dataset.tab === state.activeTab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
      btn.setAttribute('tabindex', active ? '0' : '-1');
    });
    for (const v of views) {
      const sec = document.getElementById(`view-${v}`);
      if (sec) sec.hidden = state.activeTab !== v;
    }
  }

  // --- Tab 1: Day Slots & Order Queue ---
  function orderMatchesLine(order, lineFilter, productMap) {
    if (lineFilter === 'ALL') return true;
    return (order.items || []).some(i => {
      const p = productMap[i.productId];
      return p && p.line === lineFilter;
    });
  }

  function renderSlotsTab() {
    const batch = getActiveBatch();
    const productMap = getProductMap();
    const stageMap = getStageMap();
    const batchOrders = Engine.getBatchOrders(state.orders, batch.id);
    const lines = ['ALL', ...Array.from(new Set(state.products.map(p => p.line)))];

    const bannerEl = document.getElementById('slotsBatchBanner');
    bannerEl.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.75rem;">
        <div>
          <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
            <span class="font-mono" style="font-size:0.78rem;font-weight:700;color:var(--caramel-dark);">${Engine.escHtml(batch.id)}</span>
            <h2 class="section-heading">${Engine.escHtml(batch.title)}</h2>
            <span class="status-pill tone-${statusTone(batch.status)}">${Engine.escHtml(batch.status)}</span>
          </div>
          <div class="banner-meta" style="margin-top:0.25rem;">
            <span>Cutoff: <strong>${Engine.escHtml(formatCutoff(batch.cutoff))}</strong></span>
            <span>&bull;</span>
            <span>${Engine.escHtml(batch.notes || '')}</span>
          </div>
        </div>
        <button type="button" id="btnBannerEditBatch" class="btn btn-secondary btn-sm">
          <i data-lucide="pencil" width="13" height="13" aria-hidden="true"></i>
          <span>Edit Batch</span>
        </button>
      </div>
      <div class="pill-strip custom-scroll" aria-label="Filter by product line">
        <span class="text-muted" style="font-size:0.75rem;font-weight:600;margin-right:0.25rem;">Highlight Line:</span>
        ${lines.map(line => `
          <button type="button" data-line="${Engine.escHtml(line)}"
            class="filter-pill is-soft ${state.lineFilter === line ? 'active' : ''}">
            ${line === 'ALL' ? 'All Product Lines' : Engine.escHtml(line)}
          </button>
        `).join('')}
      </div>
    `;

    // Unscheduled Queue (independent of active batch)
    const unscheduled = state.orders.filter(o => !o.dayId && orderMatchesLine(o, state.lineFilter, productMap));
    const totalUnschedCount = state.orders.filter(o => !o.dayId).length;
    document.getElementById('unscheduledBadge').textContent = `${totalUnschedCount} waiting`;

    const queueEl = document.getElementById('unscheduledList');
    if (unscheduled.length === 0) {
      queueEl.innerHTML = `
        <div class="empty-drop-box">
          <strong>${totalUnschedCount === 0 ? 'Queue cleared!' : 'No unscheduled orders match this product line.'}</strong>
          <div style="margin-top:0.35rem;">Use <strong>Simulate Order</strong> or <strong>New Order</strong> above, or drag any scheduled block back here to unschedule it.</div>
        </div>
      `;
    } else {
      queueEl.innerHTML = unscheduled.map(o => {
        const stats = Engine.calcOrder(o, productMap);
        const st = stageMap[o.stage] || Defaults.STAGES[0];
        return `
          <div class="queue-card" draggable="true" data-drag-code="${Engine.escHtml(o.code)}">
            <div class="queue-card-top">
              <button type="button" data-open-order="${Engine.escHtml(o.code)}" class="order-title-btn">
                <strong>${Engine.escHtml(o.customer)}</strong>
                <span class="order-meta-line">${Engine.escHtml(o.code)} &bull; ${Engine.escHtml(o.customerType)} &bull; Pref: ${Engine.escHtml(o.preferred || 'Any')}</span>
              </button>
              <span class="slot-chip tabular-nums">${stats.slots.toFixed(1)} slots</span>
            </div>

            <div class="order-items-mini">
              ${o.items.map(i => {
                const p = productMap[i.productId];
                return `<div>${i.qty}&times; ${Engine.escHtml(p ? p.name : i.productId)}</div>`;
              }).join('')}
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:0.4rem;flex-wrap:wrap;">
              <span class="status-pill tone-${st.tone}">
                <span class="kpi-dot dot-${st.tone}"></span>${Engine.escHtml(st.short)}
              </span>
              <span class="font-mono text-muted tabular-nums" style="font-size:0.74rem;">${Engine.formatIDR(stats.total)}</span>
            </div>

            <div class="queue-assign-box">
              <div class="queue-assign-head">
                <span>Assign to Bake Day:</span>
                <button type="button" data-autoslot="${Engine.escHtml(o.code)}" class="btn-link">Auto-Fit &rarr;</button>
              </div>
              <div class="day-assign-grid" style="--assign-cols:${Math.min(7, Math.max(1, batch.days.length))};">
                ${batch.days.map(d => {
                  const dst = Engine.getDayStats(d, batchOrders, productMap);
                  const wouldExceed = dst.usedSlots + stats.slots > dst.maxSlots;
                  const disabledAttr = d.closed ? 'disabled' : '';
                  const titleText = d.closed
                    ? `${d.short} is closed`
                    : (wouldExceed ? `Adding ${stats.slots.toFixed(1)} slots exceeds ${d.maxSlots} cap` : `${dst.freeSlots.toFixed(1)} slots open`);
                  return `
                    <button type="button"
                      data-assign-code="${Engine.escHtml(o.code)}"
                      data-assign-day="${Engine.escHtml(d.id)}"
                      ${disabledAttr}
                      title="${Engine.escHtml(titleText)}"
                      class="day-assign-btn ${wouldExceed && !d.closed ? 'will-exceed' : ''}">
                      <span>${Engine.escHtml(d.short.split(' ')[0])}</span>
                      <span class="sub-pct tabular-nums">${d.closed ? 'Off' : dst.pct + '%'}</span>
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          </div>
        `;
      }).join('');
    }

    // Visual Day Slot Columns
    const batchShifts = Engine.getBatchShifts(state.shifts, batch.id);
    const staffMap = getStaffMap();
    const gridEl = document.getElementById('daySlotsGrid');
    gridEl.style.setProperty('--day-cols', String(Math.max(1, batch.days.length)));
    gridEl.innerHTML = batch.days.map(d => {
      const st = Engine.getDayStats(d, batchOrders, productMap);
      const labor = Engine.getDayLaborStats(d, st, batchShifts, staffMap, state.recHoursPerSlot);
      const filledCells = Math.min(10, Math.round(st.pct / 10));
      const meterCells = Array.from({ length: 10 }, (_, idx) => {
        const isFilled = idx < filledCells;
        const fillClass = isFilled ? `filled-${st.loadTone}` : '';
        return `<div class="slot-meter-cell ${fillClass}"></div>`;
      }).join('');

      const visibleOrders = st.orders.filter(o => orderMatchesLine(o, state.lineFilter, productMap));
      const statusText = d.closed ? 'Closed' : `${st.pct}%`;
      const isPast = Engine.isPastDay(d.id);
      const loafPlan = Engine.calcDayLoafPlan(st.orders, productMap, {
        tinsPerTray: CONFIG.TINS_PER_TRAY || 5,
        traysPerRound: CONFIG.TRAYS_PER_OVEN_ROUND || 2,
        maxRoundsPerDay: CONFIG.MAX_ROUNDS_PER_DAY || 5
      });
      const sessionSummary = loafPlan.sessions
        .map(s => `${s.session}: ${s.loaves} tin / ${s.ovenRounds} rnd`)
        .join(' | ');
      const loafTitle = loafPlan.groups.length > 0
        ? `${sessionSummary}\n` + loafPlan.groups.map(g => `${g.group}: ${g.loaves} tin (${g.orderedUnits} ord${g.spareSlices ? `, ${g.spareSlices} spare` : ''}${g.hasAssumedMix ? ', assumes sweet' : ''})`).join(' | ')
        : 'No tins scheduled';

      return `
        <div class="day-column ${st.isOver ? 'is-overbooked' : ''} ${d.closed ? 'is-closed' : ''} ${isPast ? 'is-past' : ''}" data-drop-day="${Engine.escHtml(d.id)}">
          <div class="day-col-head">
            <div class="day-col-title-row">
              <div>
                <div class="day-col-title">${Engine.escHtml(d.short)}</div>
                <div class="day-col-sub">${Engine.escHtml(d.subtitle)}</div>
              </div>
              <div style="display:flex;flex-direction:column;align-items:flex-end;gap:0.2rem;">
                <span class="status-pill tone-${st.loadTone} tabular-nums">${statusText}</span>
                ${isPast ? `<span class="past-lock-pill" title="Past date (visual lock only)">&#128274; Past</span>` : ''}
              </div>
            </div>

            <div class="slot-meter" title="${st.usedSlots.toFixed(1)} / ${st.maxSlots} oven slots">
              ${meterCells}
            </div>

            <div class="day-col-stats tabular-nums">
              <span>${st.usedSlots.toFixed(1)} / ${st.maxSlots}u</span>
              <span style="${st.isOver ? 'color:var(--berry);font-weight:700;' : ''}">
                ${d.closed ? 'Closed' : (st.isOver ? `+${(st.usedSlots - st.maxSlots).toFixed(1)} over!` : `${st.freeSlots.toFixed(1)} free`)}
              </span>
            </div>

            <div class="day-col-stats tabular-nums" title="${Engine.escHtml(loafTitle)}" style="font-size:0.66rem;opacity:0.9;">
              <span>${loafPlan.totalLoaves} tin &middot; ${loafPlan.traysNeeded} tray</span>
              <span style="${loafPlan.isOverRounds ? 'color:var(--berry);font-weight:700;' : ''}">${loafPlan.ovenRounds}/${loafPlan.maxRoundsPerDay} rnd${loafPlan.isOverRounds ? ` (+${loafPlan.overRounds} over)` : (loafPlan.totalSpareSlices ? ` · +${loafPlan.totalSpareSlices}sp` : '')}</span>
            </div>
          </div>

          <div class="day-col-blocks">
            ${visibleOrders.length === 0 ? `
              <div class="empty-drop-box">${d.closed ? 'Day Closed' : (st.orders.length > 0 ? 'No orders in selected line' : 'Drop order here')}</div>
            ` : visibleOrders.map(o => {
              const oStats = Engine.calcOrder(o, productMap);
              const stage = stageMap[o.stage] || Defaults.STAGES[0];
              const largeClass = oStats.slots >= 10 ? 'is-large' : '';
              return `
                <button type="button"
                  draggable="true"
                  data-drag-code="${Engine.escHtml(o.code)}"
                  data-open-order="${Engine.escHtml(o.code)}"
                  data-tone="${stage.tone}"
                  class="order-block ${largeClass}">
                  <div class="order-block-top">
                    <span class="order-block-name">${Engine.escHtml(o.customer)}</span>
                    <span class="order-block-slots font-mono tabular-nums">${oStats.slots.toFixed(1)}u</span>
                  </div>
                  <div class="order-block-items">
                    ${o.items.map(i => {
                      const p = productMap[i.productId];
                      return `${i.qty}&times; ${Engine.escHtml(p ? p.short : i.productId)}`;
                    }).join(', ')}
                  </div>
                  <div class="order-block-foot">
                    <span class="text-muted">${Engine.escHtml(stage.short)}</span>
                    <span style="color:var(--caramel-dark);font-weight:600;">Move</span>
                  </div>
                </button>
              `;
            }).join('')}
          </div>

          <button type="button"
            data-labor-day="${Engine.escHtml(d.id)}"
            title="${Engine.escHtml(`${labor.staffCount} staff · ${labor.totalHours.toFixed(1)}h staffed vs ${labor.recHours.toFixed(1)}h recommended`)}"
            class="day-labor-bar">
            <span class="tabular-nums">${labor.staffCount}p &middot; ${labor.totalHours.toFixed(1)}h</span>
            <span class="status-pill tone-${labor.coverageTone}">${Engine.escHtml(labor.coverageLabel)}</span>
          </button>

          <div class="day-col-foot">
            <button type="button" data-bom-day="${Engine.escHtml(d.id)}" class="btn btn-secondary btn-sm">BOM</button>
          </div>
        </div>
      `;
    }).join('');

    // Bake-Day Product Mix Matrix
    const scheduledOrders = batchOrders.filter(o => Boolean(o.dayId));
    const productsForMatrix = state.lineFilter === 'ALL'
      ? state.products
      : state.products.filter(p => p.line === state.lineFilter);
    const matrixRows = Engine.calcProductMixMatrix(batch.days, scheduledOrders, productsForMatrix);

    document.getElementById('dayBreadMatrix').innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Product Line</th>
            <th scope="col">SKU / Bread</th>
            <th scope="col" class="text-right">Slot Weight</th>
            ${batch.days.map(d => `<th scope="col" class="text-right">${Engine.escHtml(d.short)}</th>`).join('')}
            <th scope="col" class="text-right">Batch Total</th>
            <th scope="col" class="text-right">Est. Trays</th>
          </tr>
        </thead>
        <tbody>
          ${matrixRows.map(row => `
            <tr>
              <td class="text-muted">${Engine.escHtml(row.product.line)}</td>
              <td><strong>${Engine.escHtml(row.product.name)}</strong></td>
              <td class="text-right tabular-nums text-muted">${row.product.slots.toFixed(1)}u</td>
              ${batch.days.map(d => {
                const q = row.byDay[d.id] || 0;
                return `<td class="text-right tabular-nums ${q > 0 ? '' : 'text-muted'}" style="${q > 0 ? 'font-weight:700;' : ''}">${q}</td>`;
              }).join('')}
              <td class="text-right tabular-nums"><strong>${row.totalQty} pcs</strong></td>
              <td class="text-right tabular-nums text-muted">${row.estTrays} trays</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  }

  // --- Tab 2: Kitchen Processing Board (Tentative) ---
  function renderKitchenTab() {
    const batch = getActiveBatch();
    const productMap = getProductMap();
    const stageMap = getStageMap();
    const batchOrders = Engine.getBatchOrders(state.orders, batch.id);
    const allScheduled = batchOrders.filter(o => Boolean(o.dayId));

    const dayPills = [
      { id: 'ALL', label: `All Scheduled (${allScheduled.length})`, isPast: false },
      ...batch.days.map(d => {
        const st = Engine.getDayStats(d, batchOrders, productMap);
        const isPast = Engine.isPastDay(d.id);
        return {
          id: d.id,
          label: `${isPast ? '🔒 ' : ''}${d.short} · ${st.pct}% (${st.orders.length})`,
          isPast
        };
      })
    ];

    document.getElementById('kitchenDayStrip').innerHTML = dayPills.map(p => `
      <button type="button" data-kday="${Engine.escHtml(p.id)}"
        ${p.isPast ? 'title="Past date (visual lock only)"' : ''}
        class="filter-pill ${state.kitchenDay === p.id ? 'active' : ''} ${p.isPast ? 'is-past' : ''}">
        ${Engine.escHtml(p.label)}
      </button>
    `).join('');

    const scoped = allScheduled.filter(o => state.kitchenDay === 'ALL' || o.dayId === state.kitchenDay);

    const stagePills = [
      { id: 'ALL', label: `All Stages (${scoped.length})` },
      ...Defaults.STAGES.map(s => ({
        id: s.id,
        label: `${s.short} (${scoped.filter(o => o.stage === s.id).length})`
      }))
    ];

    document.getElementById('stageFilterPills').innerHTML = stagePills.map(p => `
      <button type="button" data-kstage="${Engine.escHtml(p.id)}"
        class="filter-pill is-soft ${state.kitchenStage === p.id ? 'active' : ''}">
        ${Engine.escHtml(p.label)}
      </button>
    `).join('');

    document.querySelectorAll('.seg-btn[data-view]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === state.kitchenView);
    });

    const q = state.search.trim().toLowerCase();
    const filtered = scoped.filter(o => {
      if (state.kitchenStage !== 'ALL' && o.stage !== state.kitchenStage) return false;
      if (!q) return true;
      const itemNames = o.items.map(i => {
        const p = productMap[i.productId];
        return p ? p.name.toLowerCase() : '';
      }).join(' ');
      return (
        o.customer.toLowerCase().includes(q) ||
        o.code.toLowerCase().includes(q) ||
        itemNames.includes(q)
      );
    });

    const container = document.getElementById('kitchenContainer');
    if (filtered.length === 0) {
      container.innerHTML = `<div class="empty-drop-box">No scheduled orders in ${Engine.escHtml(batch.id)} match this filter.</div>`;
      return;
    }

    if (state.kitchenView === 'board') {
      const cols = state.kitchenStage === 'ALL'
        ? Defaults.STAGES
        : Defaults.STAGES.filter(s => s.id === state.kitchenStage);

      container.innerHTML = `
        <div class="kanban-grid">
          ${cols.map((st, colIdx) => {
            const list = filtered.filter(o => o.stage === st.id);
            const pcs = list.reduce((s, o) => s + Engine.calcOrder(o, productMap).pcs, 0);
            const stageIdx = Defaults.STAGES.findIndex(x => x.id === st.id);
            return `
              <div class="kanban-col" data-drop-stage="${Engine.escHtml(st.id)}">
                <div class="kanban-col-head">
                  <span class="kanban-col-title">
                    <span class="kpi-dot dot-${st.tone}"></span>
                    <span>${Engine.escHtml(st.short)}</span>
                  </span>
                  <span class="font-mono text-muted tabular-nums" style="font-size:0.72rem;">${list.length} &middot; ${pcs}pcs</span>
                </div>
                <div style="display:flex;flex-direction:column;gap:0.5rem;min-height:4rem;">
                  ${list.length === 0 ? `<div class="empty-drop-box" style="padding:0.9rem 0.5rem;">Drop card here</div>` : list.map(o => {
                    const stats = Engine.calcOrder(o, productMap);
                    const d = batch.days.find(x => x.id === o.dayId);
                    return `
                      <div class="kanban-card" draggable="true" data-drag-code="${Engine.escHtml(o.code)}">
                        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.4rem;">
                          <button type="button" data-open-order="${Engine.escHtml(o.code)}" class="order-title-btn">
                            <strong>${Engine.escHtml(o.customer)}</strong>
                            <span class="order-meta-line">${d ? Engine.escHtml(d.short) : ''} &bull; ${Engine.escHtml(o.fulfillment)}</span>
                          </button>
                          <span class="slot-chip tabular-nums">${stats.pcs} pcs</span>
                        </div>
                        <div class="order-items-mini">
                          ${o.items.map(i => {
                            const p = productMap[i.productId];
                            return `<div>${i.qty}&times; ${Engine.escHtml(p ? p.short : i.productId)}</div>`;
                          }).join('')}
                        </div>
                        <div class="kanban-card-foot">
                          ${stageIdx > 0
                            ? `<button type="button" data-step-code="${Engine.escHtml(o.code)}" data-step-dir="-1" class="btn btn-secondary btn-sm" title="Move back">&larr;</button>`
                            : `<span class="font-mono text-muted" style="font-size:0.7rem;">${Engine.formatIDR(stats.total)}</span>`
                          }
                          ${st.nextLabel
                            ? `<button type="button" data-step-code="${Engine.escHtml(o.code)}" data-step-dir="1" class="btn btn-soft btn-sm">Next &rarr;</button>`
                            : `<span class="status-pill tone-sage">Ready &#10003;</span>`
                          }
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else if (state.kitchenView === 'table') {
      container.innerHTML = `
        <div class="table-scroll custom-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">Bake Day</th>
                <th scope="col">Order &amp; Customer</th>
                <th scope="col">Items</th>
                <th scope="col" class="text-right">Slots</th>
                <th scope="col">Kitchen Stage</th>
                <th scope="col" class="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map(o => {
                const st = stageMap[o.stage] || Defaults.STAGES[0];
                const stats = Engine.calcOrder(o, productMap);
                const d = batch.days.find(x => x.id === o.dayId);
                return `
                  <tr>
                    <td><strong>${d ? Engine.escHtml(d.short) : '-'}</strong></td>
                    <td>
                      <button type="button" data-open-order="${Engine.escHtml(o.code)}" class="order-title-btn">
                        <strong>${Engine.escHtml(o.customer)}</strong>
                        <span class="order-meta-line">${Engine.escHtml(o.code)} &bull; ${Engine.escHtml(o.fulfillment)}</span>
                      </button>
                    </td>
                    <td>
                      ${o.items.map(i => {
                        const p = productMap[i.productId];
                        return `<div>${i.qty}&times; ${Engine.escHtml(p ? p.name : i.productId)}</div>`;
                      }).join('')}
                    </td>
                    <td class="text-right font-mono tabular-nums">${stats.slots.toFixed(1)}u</td>
                    <td>
                      <span class="status-pill tone-${st.tone}">
                        <span class="kpi-dot dot-${st.tone}"></span>${Engine.escHtml(st.short)}
                      </span>
                    </td>
                    <td class="text-right">
                      <div style="display:inline-flex;gap:0.35rem;">
                        ${Defaults.STAGES.findIndex(x => x.id === o.stage) > 0
                          ? `<button type="button" data-step-code="${Engine.escHtml(o.code)}" data-step-dir="-1" class="btn btn-secondary btn-sm">&larr;</button>`
                          : ''
                        }
                        ${st.nextLabel
                          ? `<button type="button" data-step-code="${Engine.escHtml(o.code)}" data-step-dir="1" class="btn btn-soft btn-sm">${Engine.escHtml(st.nextLabel)}</button>`
                          : `<span class="status-pill tone-sage">Ready &#10003;</span>`
                        }
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    } else {
      // Aggregated Dough & Filling Prep Sheet
      const prep = Engine.calcKitchenPrepSheet(filtered, productMap);
      const loafPlan = Engine.calcDayLoafPlan(filtered, productMap, {
        tinsPerTray: CONFIG.TINS_PER_TRAY || 5,
        traysPerRound: CONFIG.TRAYS_PER_OVEN_ROUND || 2,
        maxRoundsPerDay: CONFIG.MAX_ROUNDS_PER_DAY || 5
      });
      const sessionBadgeText = loafPlan.sessions.length > 0
        ? loafPlan.sessions.map(s => `${s.session}: ${s.loaves} tin / ${s.traysNeeded} tray / ${s.ovenRounds} rnd`).join(' • ')
        : 'No baking sessions';
      const bomSnap = Engine.calcBomForOrders(filtered, productMap, state.materials);
      const checkedSet = new Set(state.checkedPrepIds || []);
      const packRows = bomSnap.rows.filter(r => r.mat.category === 'Packaging' && r.needed > 0);

      container.innerHTML = `
        <div style="margin-bottom:0.85rem;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.5rem;">
          <div style="font-size:0.82rem;color:var(--cocoa);">
            Aggregated kitchen targets for <strong>${prep.orderCount} orders</strong> (${prep.totalPieces} SKU items &middot; <strong>${loafPlan.totalLoaves} tins</strong> &middot; ${loafPlan.traysNeeded} trays @ ${loafPlan.tinsPerTray}/tray &middot; <strong style="${loafPlan.isOverRounds ? 'color:var(--berry);' : ''}">${loafPlan.ovenRounds}/${loafPlan.maxRoundsPerDay} oven round(s)</strong> @ ${loafPlan.traysPerRound} trays${loafPlan.isOverRounds ? ` <span style="color:var(--berry);font-weight:700;">(+${loafPlan.overRounds} over cap!)</span>` : ''}).
            <div class="text-muted" style="font-size:0.75rem;margin-top:0.15rem;">${Engine.escHtml(sessionBadgeText)}</div>
          </div>
          <button type="button" id="btnClearPrepChecks" class="btn btn-secondary btn-sm no-print">Clear Checkboxes</button>
        </div>

        <div class="prep-sheet-grid">
          <div class="prep-group-card">
            <h3 class="section-heading" style="font-size:1rem;">Loaf Tins &amp; Spare Slices</h3>
            ${loafPlan.groups.length === 0 ? `<div class="text-muted" style="font-size:0.8rem;">No loaf tins required for current filter.</div>` : loafPlan.groups.map(g => {
              const checkId = `loaf:${g.group}`;
              const checked = checkedSet.has(checkId);
              const detail = g.slicesPerLoaf > 1
                ? `${g.orderedUnits} ordered slice(s) · ${g.slicesPerLoaf}/tin${g.spareSlices ? ` · ${g.spareSlices} spare` : ''}${g.hasAssumedMix ? ' · Mix assumed sweet' : ''} · ${g.bakeSession}`
                : `${g.orderedUnits} tin(s) · ${g.bakeSession}`;
              return `
                <label class="prep-check-row ${checked ? 'is-checked' : ''}">
                  <input type="checkbox" data-prep-check="${Engine.escHtml(checkId)}" ${checked ? 'checked' : ''} />
                  <div>
                    <div class="prep-row-title">${Engine.escHtml(g.group)} &mdash; ${g.loaves} tin(s)</div>
                    <div class="prep-row-detail">${Engine.escHtml(detail)}</div>
                  </div>
                </label>
              `;
            }).join('')}
          </div>

          <div class="prep-group-card">
            <h3 class="section-heading" style="font-size:1rem;">1. Base Dough Batches</h3>
            ${prep.baseDoughs.map(d => {
              const checkId = `dough:${d.name}`;
              const checked = checkedSet.has(checkId);
              const breakdown = Object.entries(d.products).map(([n, q]) => `${q} ${n}`).join(', ');
              return `
                <label class="prep-check-row ${checked ? 'is-checked' : ''}">
                  <input type="checkbox" data-prep-check="${Engine.escHtml(checkId)}" ${checked ? 'checked' : ''} />
                  <div>
                    <div class="prep-row-title">${Engine.escHtml(d.name)} &mdash; ${d.units} pcs (${d.estTrays} trays)</div>
                    <div class="prep-row-detail">${Engine.escHtml(breakdown)}</div>
                  </div>
                </label>
              `;
            }).join('')}
          </div>

          <div class="prep-group-card">
            <h3 class="section-heading" style="font-size:1rem;">2. Fillings &amp; Toppings Prep</h3>
            ${prep.fillings.map(f => {
              const checkId = `fill:${f.name}`;
              const checked = checkedSet.has(checkId);
              const breakdown = Object.entries(f.products).map(([n, q]) => `${q} ${n}`).join(', ');
              return `
                <label class="prep-check-row ${checked ? 'is-checked' : ''}">
                  <input type="checkbox" data-prep-check="${Engine.escHtml(checkId)}" ${checked ? 'checked' : ''} />
                  <div>
                    <div class="prep-row-title">${Engine.escHtml(f.name)} &mdash; ${f.qty} portions</div>
                    <div class="prep-row-detail">${Engine.escHtml(breakdown)}</div>
                  </div>
                </label>
              `;
            }).join('')}
          </div>

          <div class="prep-group-card">
            <h3 class="section-heading" style="font-size:1rem;">3. Sleeves, Boxes &amp; Labels</h3>
            ${packRows.length === 0 ? `<div class="text-muted" style="font-size:0.8rem;">No packaging items needed for current filter.</div>` : packRows.map(r => {
              const checkId = `pack:${r.mat.id}`;
              const checked = checkedSet.has(checkId);
              return `
                <label class="prep-check-row ${checked ? 'is-checked' : ''}">
                  <input type="checkbox" data-prep-check="${Engine.escHtml(checkId)}" ${checked ? 'checked' : ''} />
                  <div>
                    <div class="prep-row-title">${Engine.escHtml(r.mat.name)} &mdash; ${Engine.formatMatQty(r.mat, r.needed)}</div>
                    <div class="prep-row-detail">On-hand stock: ${Engine.formatMatQty(r.mat, r.stock)}</div>
                  </div>
                </label>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }
  }

  // --- Tab 3: Batches & Materials (BOM) / Stock ---
  function renderBomTab() {
    const batch = getActiveBatch();
    const productMap = getProductMap();
    const matMap = getMaterialMap();

    // 1. Batch Cards
    document.getElementById('batchCardsGrid').innerHTML = state.batches.map(b => {
      const bOrders = Engine.getBatchOrders(state.orders, b.id);
      const sched = bOrders.filter(o => Boolean(o.dayId));
      const usedSlots = sched.reduce((s, o) => s + Engine.calcOrder(o, productMap).slots, 0);
      const maxSlots = b.days.reduce((s, d) => s + (d.closed ? 0 : d.maxSlots), 0);
      const pct = maxSlots > 0 ? Math.round((usedSlots / maxSlots) * 100) : 0;
      const isActive = b.id === state.activeBatchId;
      const isLocked = b.status === 'LOCKED';

      return `
        <div class="batch-card ${isActive ? 'is-active' : ''}">
          <div class="batch-card-head">
            <div>
              <div class="font-mono" style="font-size:0.74rem;color:var(--caramel-dark);font-weight:700;">${Engine.escHtml(b.id)}</div>
              <h3 class="section-heading" style="font-size:1.02rem;">${Engine.escHtml(b.title)}</h3>
              <div class="text-muted" style="font-size:0.75rem;">Cutoff: ${Engine.escHtml(formatCutoff(b.cutoff))}</div>
            </div>
            <span class="status-pill tone-${statusTone(b.status)}">${Engine.escHtml(b.status)}</span>
          </div>

          <div style="display:flex;justify-content:space-between;font-size:0.78rem;color:var(--cocoa);" class="tabular-nums">
            <span>${sched.length} scheduled</span>
            <span><strong>${usedSlots.toFixed(1)} / ${maxSlots} slots (${pct}%)</strong></span>
          </div>

          <div class="batch-card-actions">
            ${isActive
              ? `<span class="status-pill tone-sage">Active Batch</span>`
              : `<button type="button" data-activate-batch="${Engine.escHtml(b.id)}" class="btn btn-primary btn-sm">Switch Active</button>`
            }
            <button type="button" data-edit-batch="${Engine.escHtml(b.id)}" class="btn btn-secondary btn-sm">Edit</button>
            <button type="button" data-toggle-lock="${Engine.escHtml(b.id)}" class="btn btn-soft btn-sm">
              ${isLocked ? 'Unlock' : 'Lock Batch'}
            </button>
          </div>
        </div>
      `;
    }).join('');

    // 2. Scope & Category Pills
    const scopes = [
      { id: 'ALL_SCHEDULED', label: `All Scheduled (${batch.id})` },
      ...batch.days.map(d => ({ id: d.id, label: d.short }))
    ];

    document.getElementById('bomScopePills').innerHTML = scopes.map(s => `
      <button type="button" data-bscope="${Engine.escHtml(s.id)}"
        class="filter-pill ${state.bomScope === s.id ? 'active' : ''}">
        ${Engine.escHtml(s.label)}
      </button>
    `).join('');

    const categories = ['ALL', ...Array.from(new Set(state.materials.map(m => m.category)))];
    document.getElementById('bomCategoryPills').innerHTML = categories.map(cat => `
      <button type="button" data-bcat="${Engine.escHtml(cat)}"
        class="filter-pill is-soft ${state.bomCategory === cat ? 'active' : ''}">
        ${cat === 'ALL' ? 'All Categories' : Engine.escHtml(cat)}
      </button>
    `).join('');

    const chk = document.getElementById('chkIncludeQueue');
    chk.checked = state.bomIncludeQueue;

    // 3. BOM Calculation
    const batchOrders = Engine.getBatchOrders(state.orders, batch.id);
    let targetOrders = state.bomScope === 'ALL_SCHEDULED'
      ? batchOrders.filter(o => Boolean(o.dayId))
      : batchOrders.filter(o => o.dayId === state.bomScope);

    if (state.bomIncludeQueue && state.bomScope === 'ALL_SCHEDULED') {
      targetOrders = targetOrders.concat(state.orders.filter(o => !o.dayId));
    }

    const dayObj = batch.days.find(d => d.id === state.bomScope);
    const scopeLabel = state.bomScope === 'ALL_SCHEDULED'
      ? (state.bomIncludeQueue ? `${batch.id} (Scheduled + Queue)` : `${batch.id} Scheduled`)
      : `${dayObj ? dayObj.full : state.bomScope} Batch`;

    const totalItems = targetOrders.reduce((s, o) => s + Engine.calcOrder(o, productMap).pcs, 0);
    document.getElementById('bomTableTitle').textContent = `${scopeLabel} — ${targetOrders.length} Orders (${totalItems} Items)`;

    const bom = Engine.calcBomForOrders(targetOrders, productMap, state.materials);
    const visibleRows = state.bomCategory === 'ALL'
      ? bom.rows
      : bom.rows.filter(r => r.mat.category === state.bomCategory);

    document.getElementById('bomTableWrap').innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Ingredient</th>
            <th scope="col" class="text-right">Needed</th>
            <th scope="col" class="text-right">On-Hand Stock</th>
            <th scope="col" class="text-right">Balance / Restock</th>
            <th scope="col" class="text-right">Est. Cost</th>
          </tr>
        </thead>
        <tbody>
          ${visibleRows.map(r => {
            const barColor = r.isShort ? 'var(--berry)' : (r.isLow ? 'var(--brioche)' : 'var(--sage)');
            const stockDispVal = r.mat.div === 1 ? r.mat.stock : (r.mat.stock / r.mat.div).toFixed(2).replace(/\.00$/, '');
            const statusHtml = r.isShort
              ? `<span class="status-pill tone-berry">Buy ${Engine.formatMatQty(r.mat, r.missing)}</span>`
              : (r.isLow
                ? `<span class="status-pill tone-amber">${Engine.formatMatQty(r.mat, r.delta)} left</span>`
                : `<span class="status-pill tone-sage">${Engine.formatMatQty(r.mat, r.delta)} left</span>`);
            return `
              <tr>
                <td>
                  <div><strong>${Engine.escHtml(r.mat.name)}</strong></div>
                  <div class="text-muted" style="font-size:0.71rem;">${Engine.escHtml(r.mat.category)}</div>
                  <div class="bom-bar">
                    <div class="bom-bar-fill" style="width:${r.pctUsed}%;background:${barColor};"></div>
                  </div>
                </td>
                <td class="text-right tabular-nums"><strong>${Engine.formatMatQty(r.mat, r.needed)}</strong></td>
                <td class="text-right">
                  <input type="number"
                    min="0"
                    step="${r.mat.div === 1 ? '1' : '0.1'}"
                    value="${stockDispVal}"
                    data-stock-id="${Engine.escHtml(r.mat.id)}"
                    aria-label="On-hand stock for ${Engine.escHtml(r.mat.name)}"
                    class="stock-input font-mono tabular-nums" />
                  <span class="text-muted" style="font-size:0.75rem;margin-left:0.2rem;">${Engine.escHtml(r.mat.displayUnit)}</span>
                </td>
                <td class="text-right tabular-nums">${statusHtml}</td>
                <td class="text-right font-mono tabular-nums text-muted">${Engine.formatIDR(r.estCost)}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="4" class="text-right">Estimated Material Cost (${Engine.escHtml(scopeLabel)})</td>
            <td class="text-right font-mono tabular-nums">${Engine.formatIDR(bom.totalEstCost)}</td>
          </tr>
        </tfoot>
      </table>
    `;

    // 4. Restock & Purchase Alert
    const badge = document.getElementById('shortageCountBadge');
    const restockEl = document.getElementById('restockList');
    if (bom.shortages.length === 0) {
      badge.className = 'status-pill tone-sage';
      badge.textContent = 'All Stocked';
      restockEl.innerHTML = `<div class="status-pill tone-sage" style="white-space:normal;padding:0.7rem 0.85rem;border-radius:var(--radius-md);">Current pantry stock covers every ingredient needed for <strong>${Engine.escHtml(scopeLabel)}</strong>. Lower any On-Hand Stock value to preview restock alerts.</div>`;
    } else {
      badge.className = 'status-pill tone-berry';
      badge.textContent = `${bom.shortages.length} to buy`;
      restockEl.innerHTML = `
        ${bom.shortages.map(s => `
          <div class="restock-item">
            <div>
              <strong>${Engine.escHtml(s.mat.name)}</strong>
              <div class="text-muted" style="font-size:0.74rem;">Short by ${Engine.formatMatQty(s.mat, s.missing)}</div>
            </div>
            <div class="font-mono tabular-nums" style="font-weight:700;color:var(--berry);">${Engine.formatIDR(s.buyCost)}</div>
          </div>
        `).join('')}
        <div style="display:flex;justify-content:space-between;padding-top:0.5rem;border-top:1px solid var(--oat-dark);font-size:0.84rem;font-weight:700;">
          <span>Est. Restock Spend</span>
          <span class="font-mono tabular-nums">${Engine.formatIDR(bom.totalRestockCost)}</span>
        </div>
      `;
    }

    // 5. Editable Recipe BOM Reference
    const accordionEl = document.getElementById('recipeBomAccordion');
    accordionEl.innerHTML = state.products.map(p => {
      const isEditing = editingRecipeProductId === p.id;
      const isOpen = isEditing || openRecipeIds.has(p.id);
      const bomEntries = Object.entries(p.bom || {});
      return `
        <details class="recipe-details" data-recipe-pid="${Engine.escHtml(p.id)}" ${isOpen ? 'open' : ''}>
          <summary>
            <span>${Engine.escHtml(p.name)}</span>
            <span class="text-muted" style="font-weight:500;font-size:0.74rem;">${p.slots.toFixed(1)}u &middot; ${bomEntries.length} items</span>
          </summary>
          <div class="recipe-body">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;">
              <span class="text-muted">Line: ${Engine.escHtml(p.line)} &bull; Tray: ${p.traySize}</span>
              <button type="button" data-toggle-edit-recipe="${Engine.escHtml(p.id)}" class="btn btn-secondary btn-sm">
                ${isEditing ? 'Done Editing' : 'Edit BOM'}
              </button>
            </div>
            ${isEditing ? `
              <div class="recipe-line" style="padding-top:0.3rem;border-top:1px dashed var(--oat-border);">
                <label for="slotWeight-${Engine.escHtml(p.id)}"><strong>Oven Slot Weight</strong></label>
                <div>
                  <input id="slotWeight-${Engine.escHtml(p.id)}" type="number" min="0.5" max="12" step="0.5"
                    value="${p.slots}" data-recipe-slot="${Engine.escHtml(p.id)}"
                    class="recipe-qty-input font-mono tabular-nums" />
                  <span class="text-muted">u</span>
                </div>
              </div>
            ` : ''}
            ${bomEntries.map(([mid, qty]) => {
              const mat = matMap[mid];
              if (!mat) return '';
              return `
                <div class="recipe-line">
                  <span>${Engine.escHtml(mat.name)}</span>
                  ${isEditing ? `
                    <div>
                      <input type="number" min="0" step="1" value="${qty}"
                        data-recipe-pid="${Engine.escHtml(p.id)}" data-recipe-mid="${Engine.escHtml(mid)}"
                        class="recipe-qty-input font-mono tabular-nums" />
                      <span class="text-muted">${Engine.escHtml(mat.unit)}</span>
                    </div>
                  ` : `
                    <span class="font-mono tabular-nums">${qty} ${Engine.escHtml(mat.unit)}</span>
                  `}
                </div>
              `;
            }).join('')}
          </div>
        </details>
      `;
    }).join('');
  }

  // --- Tab 4: Team Shifts & Hours (Model 2) ---
  function renderLaborTab() {
    const batch = getActiveBatch();
    const productMap = getProductMap();
    const staffMap = getStaffMap();
    const batchOrders = Engine.getBatchOrders(state.orders, batch.id);
    const batchShifts = Engine.getBatchShifts(state.shifts, batch.id);
    const dayMap = Object.create(null);
    for (const d of batch.days) dayMap[d.id] = d;

    const daySummaries = batch.days.map(d => {
      const slotSt = Engine.getDayStats(d, batchOrders, productMap);
      const labor = Engine.getDayLaborStats(d, slotSt, batchShifts, staffMap, state.recHoursPerSlot);
      return { slotSt, labor };
    });

    const econ = Engine.calcBatchEconomics(batchOrders, batchShifts, productMap, state.materials, staffMap);
    const understaffed = daySummaries.filter(x => !x.labor.day.closed && x.labor.hoursDelta < 0);

    document.getElementById('laborBannerSub').textContent =
      `${batch.id} (${batch.title}) — Fixed oven slot limits with labor coverage tracking (${state.recHoursPerSlot}h / slot).`;
    document.getElementById('recHoursInput').value = String(state.recHoursPerSlot);

    const roleBtn = document.getElementById('btnToggleRoleView');
    if (state.ownerView) {
      roleBtn.className = 'btn btn-soft btn-sm';
      roleBtn.textContent = 'Owner View: Rates Visible';
    } else {
      roleBtn.className = 'btn btn-amber btn-sm';
      roleBtn.textContent = 'Staff View: Payroll Hidden';
    }

    const kpiCards = [
      {
        title: 'Weekly Staff Hours',
        value: `${econ.totalHours.toFixed(1)}h`,
        unit: `${econ.loggedHours.toFixed(1)}h worked`,
        sub: `${batchShifts.length} shift(s) across ${batch.id}`,
        dot: 'dot-caramel'
      },
      {
        title: 'Understaffed Bake Days',
        value: String(understaffed.length),
        unit: understaffed.length === 1 ? 'day short' : 'days short',
        sub: understaffed.length > 0
          ? `Short: ${understaffed.map(u => `${u.labor.day.short} (${u.labor.coverageLabel})`).join(', ')}`
          : 'All open days meet hour benchmark',
        dot: understaffed.length > 0 ? 'dot-berry' : 'dot-sage'
      },
      {
        title: 'Est. Labor + Ongkos',
        value: state.ownerView ? Engine.formatIDR(econ.laborCost) : 'Hidden',
        unit: state.ownerView ? 'batch labor' : 'Owner only',
        sub: state.ownerView ? 'Demo hourly fees + transport allowances' : 'Switch to Owner View to view payroll',
        dot: 'dot-amber'
      },
      {
        title: state.ownerView ? 'Est. Batch Margin' : 'Hours / Oven Slot',
        value: state.ownerView
          ? Engine.formatIDR(econ.estMargin)
          : `${econ.totalSlots > 0 ? (econ.totalHours / econ.totalSlots).toFixed(2) : '0.00'}h/u`,
        unit: state.ownerView ? 'Rev − BOM − Labor' : 'team efficiency',
        sub: state.ownerView
          ? `Rev ${Engine.formatIDR(econ.grossRevenue)} · BOM ${Engine.formatIDR(econ.bomCost)}`
          : `${econ.totalSlots.toFixed(1)} scheduled oven slots`,
        dot: econ.estMargin >= 0 ? 'dot-sage' : 'dot-berry'
      }
    ];

    document.getElementById('laborKpiGrid').innerHTML = kpiCards.map(c => `
      <div class="bakery-card kpi-card">
        <div class="kpi-top">
          <span class="kpi-label">${Engine.escHtml(c.title)}</span>
          <span class="kpi-dot ${c.dot}" aria-hidden="true"></span>
        </div>
        <div class="kpi-value-row">
          <span class="kpi-value tabular-nums">${Engine.escHtml(c.value)}</span>
          <span class="kpi-unit">${Engine.escHtml(c.unit)}</span>
        </div>
        <div class="kpi-sub">${Engine.escHtml(c.sub)}</div>
      </div>
    `).join('');

    // 7-day Fixed Cap + Labor Coverage strip
    const laborGrid = document.getElementById('laborDayGrid');
    laborGrid.style.setProperty('--day-cols', String(Math.max(1, batch.days.length)));
    laborGrid.innerHTML = daySummaries.map(({ slotSt, labor }) => {
      const selected = state.laborDay === labor.day.id;
      const isPast = Engine.isPastDay(labor.day.id);
      const barPct = Math.min(100, slotSt.pct);
      const barColor = slotSt.loadTone === 'berry' ? 'var(--berry)' : (slotSt.loadTone === 'amber' ? 'var(--brioche)' : 'var(--sage)');
      return `
        <button type="button" data-labor-select-day="${Engine.escHtml(labor.day.id)}"
          ${isPast ? 'title="Past date (visual lock only)"' : ''}
          class="labor-day-card ${selected ? 'is-selected' : ''} ${isPast ? 'is-past' : ''}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.35rem;">
            <strong style="font-size:0.84rem;">${isPast ? '&#128274; ' : ''}${Engine.escHtml(labor.day.short)}</strong>
            <span class="font-mono text-muted tabular-nums" style="font-size:0.74rem;">${slotSt.usedSlots.toFixed(1)}/${slotSt.maxSlots}u</span>
          </div>
          <div class="labor-meter">
            <div class="labor-meter-fill" style="width:${barPct}%;background:${barColor};"></div>
          </div>
          <div class="text-muted tabular-nums" style="font-size:0.74rem;">
            ${labor.day.closed ? 'Day Closed' : `${labor.totalHours.toFixed(1)}h / ${labor.recHours.toFixed(1)}h rec`}
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.3rem;flex-wrap:wrap;">
            <span class="status-pill tone-${labor.coverageTone}">${Engine.escHtml(labor.coverageLabel)}</span>
            ${isPast ? `<span class="past-lock-pill">Past</span>` : ''}
          </div>
        </button>
      `;
    }).join('');

    // Filter pills (All Days + Staff)
    document.getElementById('laborFilterPills').innerHTML = `
      <button type="button" data-labor-filter-day="ALL"
        class="filter-pill ${state.laborDay === 'ALL' ? 'active' : ''}">
        All Days (${batchShifts.length})
      </button>
      ${state.staff.map(st => `
        <button type="button" data-labor-filter-staff="${Engine.escHtml(st.id)}"
          class="filter-pill is-soft ${state.laborStaff === st.id ? 'active' : ''}">
          ${Engine.escHtml(st.name.split(' ')[0])}
        </button>
      `).join('')}
    `;

    // Filtered Timesheet Table
    const filteredShifts = batchShifts.filter(sh => {
      if (state.laborDay !== 'ALL' && sh.dayId !== state.laborDay) return false;
      if (state.laborStaff !== 'ALL' && sh.staffId !== state.laborStaff) return false;
      return true;
    }).sort((a, b) => (a.dayId || '').localeCompare(b.dayId || '') || (a.start || '').localeCompare(b.start || ''));

    const tsWrap = document.getElementById('timesheetTableWrap');
    if (filteredShifts.length === 0) {
      tsWrap.innerHTML = `<div class="empty-drop-box">No shifts match the current filter. Click <strong>Add Shift</strong> above to log a shift.</div>`;
    } else {
      tsWrap.innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              <th scope="col">Tanggal</th>
              <th scope="col">Nama</th>
              <th scope="col">Start</th>
              <th scope="col">End</th>
              <th scope="col" class="text-right">Total Hrs</th>
              <th scope="col" class="text-right">Fee/hr</th>
              <th scope="col" class="text-right">Ongkos</th>
              <th scope="col" class="text-right">Total Fee</th>
              <th scope="col">Status</th>
              <th scope="col">Notes</th>
              <th scope="col" class="text-right">Edit</th>
            </tr>
          </thead>
          <tbody>
            ${filteredShifts.map(sh => {
              const member = staffMap[sh.staffId];
              const d = dayMap[sh.dayId];
              const pay = Engine.calcShiftPay(sh, staffMap);
              const isWorked = sh.status === 'Worked';
              const isPastRow = Engine.isPastDay(sh.dayId);
              return `
                <tr class="${isPastRow ? 'is-past-row' : ''}">
                  <td>
                    <strong>${d ? Engine.escHtml(d.short) : Engine.escHtml(sh.dayId)}</strong>
                    ${isPastRow ? ` <span class="past-lock-pill" title="Past date (visual lock only)">&#128274;</span>` : ''}
                  </td>
                  <td>
                    <button type="button" data-edit-shift="${Engine.escHtml(sh.id)}" class="order-title-btn">
                      <strong>${Engine.escHtml(member ? member.name : sh.staffId)}</strong>
                      <span class="order-meta-line">${Engine.escHtml(member ? member.role : '')}</span>
                    </button>
                  </td>
                  <td class="font-mono tabular-nums">${Engine.escHtml(sh.start)}</td>
                  <td class="font-mono tabular-nums">${Engine.escHtml(sh.end)}</td>
                  <td class="text-right font-mono tabular-nums"><strong>${pay.hrs.toFixed(1)}h</strong></td>
                  <td class="text-right font-mono tabular-nums text-muted">
                    ${state.ownerView ? (member && member.isLead ? 'Lead' : Engine.formatIDR(pay.rate)) : '••••'}
                  </td>
                  <td class="text-right font-mono tabular-nums text-muted">
                    ${state.ownerView ? Engine.formatIDR(pay.ongkos) : '••••'}
                  </td>
                  <td class="text-right font-mono tabular-nums">
                    <strong>${state.ownerView ? (member && member.isLead && pay.total === 0 ? '—' : Engine.formatIDR(pay.total)) : 'Hidden'}</strong>
                  </td>
                  <td>
                    <button type="button" data-toggle-shift-status="${Engine.escHtml(sh.id)}"
                      class="status-pill ${isWorked ? 'tone-sage' : 'tone-amber'}" style="cursor:pointer;">
                      ${Engine.escHtml(sh.status || 'Planned')}
                    </button>
                  </td>
                  <td class="text-muted">${Engine.escHtml(sh.notes || '—')}</td>
                  <td class="text-right">
                    <button type="button" data-edit-shift="${Engine.escHtml(sh.id)}" class="btn btn-secondary btn-sm">Edit</button>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      `;
    }

    // Weekly Per-Person Summary Cards
    document.getElementById('staffSummaryGrid').innerHTML = state.staff.map(st => {
      const personShifts = batchShifts.filter(sh => sh.staffId === st.id);
      let hrs = 0;
      let workedHrs = 0;
      let ongkos = 0;
      let payout = 0;
      for (const sh of personShifts) {
        const pay = Engine.calcShiftPay(sh, staffMap);
        hrs += pay.hrs;
        ongkos += pay.ongkos;
        payout += pay.total;
        if (sh.status === 'Worked') workedHrs += pay.hrs;
      }
      return `
        <div class="staff-summary-card">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.5rem;">
            <div>
              <strong style="font-size:0.9rem;">${Engine.escHtml(st.name)}</strong>
              <div class="text-muted" style="font-size:0.74rem;">${Engine.escHtml(st.role)}</div>
            </div>
            <span class="slot-chip tabular-nums">${personShifts.length} ${personShifts.length === 1 ? 'shift' : 'shifts'}</span>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:0.8rem;" class="tabular-nums">
            <span class="text-muted">Weekly Hours</span>
            <strong>${hrs.toFixed(1)}h (${workedHrs.toFixed(1)}h worked)</strong>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:0.8rem;" class="tabular-nums">
            <span class="text-muted">${state.ownerView ? 'Ongkos & Payout' : 'Payroll'}</span>
            <strong class="font-mono">${state.ownerView ? (st.isLead && payout === 0 ? 'Lead' : `${Engine.formatIDR(payout)} (${Engine.formatIDR(ongkos)} transp.)`) : 'Hidden'}</strong>
          </div>
          <button type="button" data-quick-add-staff-shift="${Engine.escHtml(st.id)}" class="btn btn-soft btn-sm">+ Shift for ${Engine.escHtml(st.name.split(' ')[0])}</button>
        </div>
      `;
    }).join('');
  }

  // --- Modals ---
  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = true;
    if (id === 'orderModal') activeOrderCode = null;
    if (id === 'shiftModal') editingShiftId = null;
  }

  function updateShiftPreview() {
    const staffMap = getStaffMap();
    const st = staffMap[document.getElementById('sfStaff').value];
    const start = document.getElementById('sfStart').value;
    const end = document.getElementById('sfEnd').value;
    const ongkos = Number(document.getElementById('sfOngkos').value) || 0;
    const pay = Engine.calcShiftPay({ staffId: st ? st.id : '', start, end, ongkos }, staffMap);
    const feeStr = state.ownerView
      ? (st && st.isLead ? 'Lead (no hourly fee)' : Engine.formatIDR(pay.total))
      : 'Payroll hidden (Staff View)';
    document.getElementById('sfPreview').textContent = `${pay.hrs.toFixed(1)} hrs · ${feeStr}`;
  }

  function openShiftModal(shiftId, preStaffId, preDayId) {
    const batch = getActiveBatch();
    const productMap = getProductMap();
    const batchOrders = Engine.getBatchOrders(state.orders, batch.id);
    const existing = shiftId ? state.shifts.find(s => s.id === shiftId) : null;
    editingShiftId = existing ? existing.id : null;

    document.getElementById('sfStaff').innerHTML = state.staff.map(s =>
      `<option value="${Engine.escHtml(s.id)}">${Engine.escHtml(s.name)} (${Engine.escHtml(s.role)})</option>`
    ).join('');
    document.getElementById('sfDay').innerHTML = batch.days.map(d => {
      const dst = Engine.getDayStats(d, batchOrders, productMap);
      return `<option value="${Engine.escHtml(d.id)}">${Engine.escHtml(d.short)} (${dst.usedSlots.toFixed(1)}/${dst.maxSlots}u)</option>`;
    }).join('');

    const fallbackDay = (state.laborDay !== 'ALL' && batch.days.some(d => d.id === state.laborDay))
      ? state.laborDay
      : (batch.days[batch.days.length - 2] ? batch.days[batch.days.length - 2].id : batch.days[0].id);
    const staffId = existing ? existing.staffId : (preStaffId || (state.staff[2] ? state.staff[2].id : state.staff[0].id));
    const dayId = existing ? existing.dayId : (preDayId || fallbackDay);

    document.getElementById('shiftModalTitle').textContent = existing ? 'Edit Shift Entry' : 'Add Kitchen Shift';
    document.getElementById('sfStaff').value = staffId;
    document.getElementById('sfDay').value = dayId;
    document.getElementById('sfStart').value = existing ? existing.start : '08:00';
    document.getElementById('sfEnd').value = existing ? existing.end : '13:00';
    const member = getStaffMap()[staffId];
    const ongkosEl = document.getElementById('sfOngkos');
    if (state.ownerView) {
      ongkosEl.disabled = false;
      ongkosEl.placeholder = '0';
      ongkosEl.value = existing ? existing.ongkos : (member ? member.defaultOngkos : 0);
    } else {
      ongkosEl.disabled = true;
      ongkosEl.value = '';
      ongkosEl.placeholder = 'Hidden';
    }
    document.getElementById('sfStatus').value = existing ? existing.status : 'Planned';
    document.getElementById('sfNotes').value = existing ? (existing.notes || '') : '';
    document.getElementById('btnDeleteShift').hidden = !existing;

    updateShiftPreview();
    document.getElementById('shiftModal').hidden = false;
  }

  function renderStaffModalList() {
    document.getElementById('staffListWrap').innerHTML = state.staff.map(st => `
      <div class="staff-roster-row">
        <div>
          <strong style="font-size:0.86rem;">${Engine.escHtml(st.name)}</strong>
          <div class="text-muted" style="font-size:0.74rem;">${Engine.escHtml(st.role)}${st.isLead ? ' · Lead' : ''}</div>
        </div>
        <div class="field-group">
          <label class="field-label" for="rate-${Engine.escHtml(st.id)}">Rate / hr (Rp)</label>
          <input id="rate-${Engine.escHtml(st.id)}" type="number" min="0" step="1000"
            value="${state.ownerView ? st.rate : ''}"
            placeholder="${state.ownerView ? '0' : 'Hidden'}"
            ${!state.ownerView || st.isLead ? 'disabled' : ''}
            data-staff-rate="${Engine.escHtml(st.id)}"
            class="input-control input-control-sm font-mono tabular-nums" />
        </div>
        <div class="field-group">
          <label class="field-label" for="ongkos-${Engine.escHtml(st.id)}">Default Ongkos</label>
          <input id="ongkos-${Engine.escHtml(st.id)}" type="number" min="0" step="5000"
            value="${state.ownerView ? st.defaultOngkos : ''}"
            placeholder="${state.ownerView ? '0' : 'Hidden'}"
            ${!state.ownerView ? 'disabled' : ''}
            data-staff-ongkos="${Engine.escHtml(st.id)}"
            class="input-control input-control-sm font-mono tabular-nums" />
        </div>
      </div>
    `).join('');
  }

  function openStaffModal() {
    renderStaffModalList();
    const rateInp = document.getElementById('newStaffRate');
    const ongInp = document.getElementById('newStaffOngkos');
    if (rateInp && ongInp) {
      rateInp.disabled = !state.ownerView;
      ongInp.disabled = !state.ownerView;
      if (!state.ownerView) {
        rateInp.value = '';
        rateInp.placeholder = 'Hidden';
        ongInp.value = '';
        ongInp.placeholder = 'Hidden';
      } else {
        rateInp.placeholder = '12000';
        ongInp.placeholder = '20000';
        if (!rateInp.value) rateInp.value = '12000';
        if (!ongInp.value) ongInp.value = '20000';
      }
    }
    document.getElementById('staffModal').hidden = false;
  }

  function openOrderModal(code) {
    const order = state.orders.find(o => o.code === code);
    if (!order) return;
    activeOrderCode = code;
    const batch = state.batches.find(b => b.id === order.batchId) || getActiveBatch();
    const productMap = getProductMap();
    const stageMap = getStageMap();
    const matMap = getMaterialMap();
    const batchOrders = Engine.getBatchOrders(state.orders, batch.id);
    const stats = Engine.calcOrder(order, productMap);
    const st = stageMap[order.stage] || Defaults.STAGES[0];
    const orderBom = Engine.calcBomForOrders([order], productMap, state.materials);
    const usedMats = Object.entries(orderBom.totalsByMatId).filter(([, v]) => v > 0);

    document.getElementById('modalOrderCode').textContent = `${order.code} · ${order.channel || 'Webapp PO'} · ${order.fulfillment}`;
    document.getElementById('modalCustomer').textContent = `${order.customer} (${order.customerType || 'direct customer'})`;

    document.getElementById('modalBody').innerHTML = `
      <div style="padding:0.8rem;border-radius:var(--radius-md);background:var(--oat-soft);border:1px solid var(--oat-dark);display:flex;flex-direction:column;gap:0.55rem;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;">
          <strong style="font-size:0.84rem;">Assigned Bake Day (${stats.slots.toFixed(1)} oven slots)</strong>
          ${order.dayId
            ? `<button type="button" id="btnUnscheduleOrder" class="btn-link">Return to Queue</button>`
            : `<span class="status-pill tone-amber">Unscheduled</span>`
          }
        </div>
        <div class="day-assign-grid">
          ${batch.days.map(d => {
            const dst = Engine.getDayStats(d, batchOrders, productMap);
            const isCurr = order.dayId === d.id;
            return `
              <button type="button" data-modal-move-day="${Engine.escHtml(d.id)}"
                ${d.closed ? 'disabled' : ''}
                class="day-assign-btn"
                style="${isCurr ? 'background:var(--espresso);color:var(--cream);border-color:var(--espresso);' : ''}">
                <span>${Engine.escHtml(d.short)}</span>
                <span class="sub-pct" style="${isCurr ? 'color:#E8DDD0;' : ''}">${d.closed ? 'Closed' : dst.pct + '%'}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <div style="border:1px solid var(--oat-dark);border-radius:var(--radius-md);overflow:hidden;">
        <div style="background:var(--oat-soft);padding:0.6rem 0.85rem;font-weight:700;font-size:0.82rem;display:flex;justify-content:space-between;">
          <span>Order Items (${stats.pcs} pcs)</span>
          <span class="font-mono tabular-nums">${Engine.formatIDR(stats.total)}</span>
        </div>
        <div style="padding:0.4rem 0.85rem;display:flex;flex-direction:column;gap:0.35rem;font-size:0.8rem;">
          ${order.items.map(i => {
            const p = productMap[i.productId];
            return `
              <div style="display:flex;justify-content:space-between;padding:0.25rem 0;border-bottom:1px solid var(--oat);">
                <span>${i.qty}&times; ${Engine.escHtml(p ? p.name : i.productId)}</span>
                <span class="font-mono text-muted tabular-nums">${((p ? p.slots : 0) * i.qty).toFixed(1)}u &middot; ${Engine.formatIDR((p ? p.price : 0) * i.qty)}</span>
              </div>
            `;
          }).join('')}
          <div style="display:flex;justify-content:space-between;font-size:0.76rem;color:var(--muted-cocoa);padding-top:0.2rem;">
            <span>QRIS 2-Digit Unique Code</span>
            <span class="font-mono tabular-nums">+${order.uniqueCode || 0}</span>
          </div>
        </div>
      </div>

      <div style="border:1px solid var(--oat-dark);border-radius:var(--radius-md);padding:0.75rem;display:flex;flex-direction:column;gap:0.45rem;">
        <strong style="font-size:0.8rem;">BOM Ingredients Consumed</strong>
        <div style="display:flex;flex-wrap:wrap;gap:0.35rem;">
          ${usedMats.map(([mid, qty]) => {
            const m = matMap[mid];
            return `<span class="slot-chip font-mono" style="color:var(--espresso);">${Engine.escHtml(m ? m.name : mid)}: ${Math.round(qty)}${Engine.escHtml(m ? m.unit : '')}</span>`;
          }).join('')}
        </div>
      </div>

      <div style="font-size:0.78rem;color:var(--muted-cocoa);display:flex;flex-wrap:wrap;gap:0.75rem;">
        <span>WhatsApp: <strong style="color:var(--espresso);">${Engine.escHtml(order.wa || '-')}</strong></span>
        <span>Stage: <strong style="color:var(--espresso);">${Engine.escHtml(st.label)}</strong> (${Engine.escHtml(st.webappStatus)})</span>
      </div>

      ${order.notes ? `<div class="status-pill tone-amber" style="white-space:normal;border-radius:var(--radius-md);padding:0.55rem 0.75rem;">Notes: ${Engine.escHtml(order.notes)}</div>` : ''}
    `;

    const stageIdx = Defaults.STAGES.findIndex(s => s.id === order.stage);
    const hasPrev = stageIdx > 0;
    const hasNext = stageIdx < Defaults.STAGES.length - 1;
    document.getElementById('modalActions').innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:0.4rem;">
        <button type="button" id="btnModalCopyWa" class="btn btn-soft btn-sm">Copy WhatsApp</button>
        <button type="button" id="btnModalDelete" class="btn btn-danger-soft btn-sm">Delete</button>
      </div>
      <div class="modal-footer-right">
        ${hasPrev ? `<button type="button" id="btnModalPrevStage" class="btn btn-secondary btn-sm">&larr; Back</button>` : ''}
        ${hasNext
          ? `<button type="button" id="btnModalNextStage" class="btn btn-primary btn-sm">${Engine.escHtml(st.nextLabel)}</button>`
          : `<span class="status-pill tone-sage">Packed &amp; Ready &#10003;</span>`
        }
      </div>
    `;

    document.getElementById('orderModal').hidden = false;
  }

  function renderNewOrderItems() {
    const productMap = getProductMap();
    const listEl = document.getElementById('newOrderItemsList');
    listEl.innerHTML = draftOrderItems.map((line, idx) => `
      <div class="order-item-row">
        <div class="field-group">
          <label class="field-label" for="draftProd-${idx}">Product</label>
          <select id="draftProd-${idx}" data-draft-prod="${idx}" class="input-control input-control-sm">
            ${state.products.map(p => `
              <option value="${Engine.escHtml(p.id)}" ${p.id === line.productId ? 'selected' : ''}>
                ${Engine.escHtml(p.name)} (${Engine.formatIDR(p.price)} · ${p.slots.toFixed(1)}u)
              </option>
            `).join('')}
          </select>
        </div>
        <div class="field-group">
          <label class="field-label" for="draftQty-${idx}">Qty</label>
          <input id="draftQty-${idx}" type="number" min="1" max="50" value="${line.qty}" data-draft-qty="${idx}" class="input-control input-control-sm tabular-nums" />
        </div>
        <button type="button" data-draft-remove="${idx}" class="btn btn-danger-soft btn-sm" ${draftOrderItems.length <= 1 ? 'disabled' : ''}>
          Remove
        </button>
      </div>
    `).join('');

    const calc = Engine.calcOrder({ items: draftOrderItems, uniqueCode: draftUniqueCode }, productMap);
    document.getElementById('newOrdSlotsInfo').textContent = `${calc.slots.toFixed(1)} oven slots · ${calc.pcs} pcs · Unique code +${draftUniqueCode}`;
    document.getElementById('newOrdTotal').textContent = Engine.formatIDR(calc.total);
  }

  function openNewOrderModal() {
    const batch = getActiveBatch();
    draftUniqueCode = 11 + Math.floor(Math.random() * 88);
    draftOrderItems = [{ productId: state.products[0].id, qty: 4 }];

    document.getElementById('newOrdCustomer').value = '';
    document.getElementById('newOrdWa').value = '+62 812-0000-' + String(state.nextSeq).padStart(4, '0');
    document.getElementById('newOrdNotes').value = '';

    const daySelect = document.getElementById('newOrdDay');
    daySelect.innerHTML = `
      <option value="">Incoming Queue (Unscheduled)</option>
      ${batch.days.map(d => `<option value="${Engine.escHtml(d.id)}" ${d.closed ? 'disabled' : ''}>${Engine.escHtml(d.full)} (${Engine.escHtml(d.subtitle)})${d.closed ? ' - Closed' : ''}</option>`).join('')}
    `;

    renderNewOrderItems();
    document.getElementById('newOrderModal').hidden = false;
  }

  function openCapacityModal() {
    const batch = getActiveBatch();
    const productMap = getProductMap();
    const batchOrders = Engine.getBatchOrders(state.orders, batch.id);
    const form = document.getElementById('capacityForm');

    form.innerHTML = batch.days.map(d => {
      const st = Engine.getDayStats(d, batchOrders, productMap);
      return `
        <div style="padding:0.8rem;border-radius:var(--radius-md);background:var(--oat-soft);border:1px solid var(--oat-dark);display:flex;flex-direction:column;gap:0.45rem;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;">
            <div>
              <strong>${Engine.escHtml(d.full)}</strong>
              <span class="text-muted" style="font-size:0.75rem;"> (${Engine.escHtml(d.subtitle)})</span>
            </div>
            <button type="button" data-toggle-day-closed="${Engine.escHtml(d.id)}"
              class="btn btn-sm ${d.closed ? 'btn-amber' : 'btn-secondary'}">
              ${d.closed ? 'Closed (Re-open)' : 'Open'}
            </button>
          </div>
          <div style="display:flex;align-items:center;gap:0.6rem;">
            <input type="range" min="12" max="100" step="2" value="${d.maxSlots}" data-cap-day="${Engine.escHtml(d.id)}" style="flex:1;accent-color:var(--caramel-dark);" />
            <span class="font-mono tabular-nums" id="capVal-${Engine.escHtml(d.id)}" style="font-size:0.8rem;font-weight:700;">${d.maxSlots} slots</span>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:0.75rem;color:var(--muted-cocoa);" class="tabular-nums">
            <span>Scheduled: ${st.usedSlots.toFixed(1)} slots (${st.orders.length} orders)</span>
            <span>Load: <strong id="capPct-${Engine.escHtml(d.id)}">${d.closed ? 'Closed' : st.pct + '%'}</strong></span>
          </div>
        </div>
      `;
    }).join('');

    document.getElementById('capacityModal').hidden = false;
  }

  function openBatchModal(mode, batchId) {
    batchModalMode = mode;
    const isEdit = mode === 'edit';
    const b = isEdit ? state.batches.find(x => x.id === batchId) : null;

    document.getElementById('batchModalTitle').textContent = isEdit ? `Edit Batch: ${b.id}` : 'Create New Production Batch';
    document.getElementById('submitBatchBtn').textContent = isEdit ? 'Save Batch Changes' : 'Create Batch';

    const idInp = document.getElementById('batchIdInput');
    idInp.value = isEdit ? b.id : `BATCH-202612-W${52 + state.batches.length - 1}`;
    idInp.readOnly = isEdit;

    document.getElementById('batchTitleInput').value = isEdit ? b.title : 'New Year Full-Week Roti Sisir & Bread PO';
    document.getElementById('batchStatusInput').value = isEdit ? b.status : 'OPEN';
    document.getElementById('batchCutoffInput').value = isEdit ? b.cutoff : '2026-12-27T21:00';
    document.getElementById('batchStartDateInput').value = isEdit && b.days[0] ? b.days[0].id : '2026-12-28';
    document.getElementById('batchStartDateInput').disabled = isEdit;
    document.getElementById('batchDayGenFields').hidden = isEdit;
    if (!isEdit) {
      document.getElementById('batchDayCountInput').value = '7';
    }
    document.getElementById('batchNotesInput').value = isEdit ? (b.notes || '') : '';

    document.getElementById('batchModal').hidden = false;
  }

  function generateDaysFromStart(startDateStr, count, defaultCap) {
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const weekdaySubtitles = {
      Mon: 'Week Start',
      Tue: 'Midweek',
      Wed: 'Midweek',
      Thu: 'Pre-Weekend',
      Fri: 'Busy Day',
      Sat: 'Main PO',
      Sun: 'Weekend'
    };
    const days = [];
    const base = new Date(startDateStr + 'T00:00:00Z');
    for (let i = 0; i < count; i++) {
      const dt = new Date(base.getTime() + i * 86400000);
      const iso = dt.toISOString().slice(0, 10);
      const wk = names[dt.getUTCDay()];
      const dd = dt.getUTCDate();
      const mon = months[dt.getUTCMonth()];
      days.push({
        id: iso,
        short: `${wk} ${dd}`,
        full: `${wk}, ${dd} ${mon}`,
        subtitle: weekdaySubtitles[wk] || 'Bake Day',
        maxSlots: defaultCap,
        closed: false
      });
    }
    return days;
  }

  // --- Main Render ---
  function render() {
    renderHeader();
    renderKpis();
    renderTabs();
    if (state.activeTab === 'slots') renderSlotsTab();
    else if (state.activeTab === 'kitchen') renderKitchenTab();
    else if (state.activeTab === 'bom') renderBomTab();
    else if (state.activeTab === 'labor') renderLaborTab();
    refreshIcons();
  }

  // --- Event Wiring ---
  function bindEvents() {
    document.getElementById('headerBatchSelect').addEventListener('change', e => {
      setActiveBatch(e.target.value);
    });

    document.getElementById('btnNewOrder').addEventListener('click', openNewOrderModal);
    document.getElementById('btnSimulate').addEventListener('click', simulateIncomingOrder);
    document.getElementById('btnCapacity').addEventListener('click', openCapacityModal);
    document.getElementById('btnReset').addEventListener('click', () => {
      state = store.reset();
      activeOrderCode = null;
      editingRecipeProductId = null;
      editingShiftId = null;
      openRecipeIds.clear();
      document.getElementById('searchInput').value = '';
      toast('Demo data reset to initial state');
      render();
    });

    document.querySelectorAll('.nav-pill[data-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.tab;
        persist();
        render();
      });
    });

    document.getElementById('kpiGrid').addEventListener('click', e => {
      const card = e.target.closest('[data-goto]');
      if (!card) return;
      state.activeTab = card.dataset.goto;
      persist();
      render();
    });

    // Tab 1 actions
    document.getElementById('btnAutoSlotAll').addEventListener('click', autoSlotAll);
    document.getElementById('btnJumpBom').addEventListener('click', () => {
      state.activeTab = 'bom';
      persist();
      render();
    });

    document.getElementById('view-slots').addEventListener('click', e => {
      if (Date.now() - lastDragEndTs < 180) return;

      const editBatchBtn = e.target.closest('#btnBannerEditBatch');
      if (editBatchBtn) {
        openBatchModal('edit', getActiveBatch().id);
        return;
      }

      const lineBtn = e.target.closest('[data-line]');
      if (lineBtn) {
        state.lineFilter = lineBtn.dataset.line;
        persist();
        renderSlotsTab();
        refreshIcons();
        return;
      }

      const assignBtn = e.target.closest('[data-assign-code]');
      if (assignBtn) {
        assignOrderToDay(assignBtn.dataset.assignCode, assignBtn.dataset.assignDay);
        return;
      }

      const autoBtn = e.target.closest('[data-autoslot]');
      if (autoBtn) {
        autoSlotOrder(autoBtn.dataset.autoslot);
        return;
      }

      const laborDayBtn = e.target.closest('[data-labor-day]');
      if (laborDayBtn) {
        state.laborDay = laborDayBtn.dataset.laborDay;
        state.activeTab = 'labor';
        persist();
        render();
        return;
      }

      const bomDayBtn = e.target.closest('[data-bom-day]');
      if (bomDayBtn) {
        state.bomScope = bomDayBtn.dataset.bomDay;
        state.activeTab = 'bom';
        persist();
        render();
        return;
      }

      const kitDayBtn = e.target.closest('[data-kitchen-day]');
      if (kitDayBtn) {
        state.kitchenDay = kitDayBtn.dataset.kitchenDay;
        state.activeTab = 'kitchen';
        persist();
        render();
        return;
      }

      const openBtn = e.target.closest('[data-open-order]');
      if (openBtn) {
        openOrderModal(openBtn.dataset.openOrder);
      }
    });

    // Drag and Drop in Tab 1 & Tab 2
    document.addEventListener('dragstart', e => {
      const item = e.target.closest('[data-drag-code]');
      if (!item) return;
      draggedOrderCode = item.dataset.dragCode;
      item.classList.add('is-dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', draggedOrderCode);
      }
    });

    document.addEventListener('dragend', e => {
      const item = e.target.closest('[data-drag-code]');
      if (item) item.classList.remove('is-dragging');
      document.querySelectorAll('.is-drag-over').forEach(el => el.classList.remove('is-drag-over'));
      draggedOrderCode = null;
      lastDragEndTs = Date.now();
    });

    document.addEventListener('dragover', e => {
      const dayZone = e.target.closest('[data-drop-day], #unscheduledList');
      const stageZone = e.target.closest('[data-drop-stage]');
      if (dayZone || stageZone) {
        e.preventDefault();
        const zone = dayZone || stageZone;
        zone.classList.add('is-drag-over');
      }
    });

    document.addEventListener('dragleave', e => {
      const zone = e.target.closest('[data-drop-day], #unscheduledList, [data-drop-stage]');
      if (zone && !zone.contains(e.relatedTarget)) {
        zone.classList.remove('is-drag-over');
      }
    });

    document.addEventListener('drop', e => {
      const dayZone = e.target.closest('[data-drop-day]');
      const queueZone = e.target.closest('#unscheduledList');
      const stageZone = e.target.closest('[data-drop-stage]');
      if (!dayZone && !queueZone && !stageZone) return;

      e.preventDefault();
      document.querySelectorAll('.is-drag-over').forEach(el => el.classList.remove('is-drag-over'));
      const code = draggedOrderCode || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
      if (!code) return;

      if (dayZone) {
        assignOrderToDay(code, dayZone.dataset.dropDay);
      } else if (queueZone) {
        assignOrderToDay(code, null);
      } else if (stageZone) {
        moveOrderStage(code, stageZone.dataset.dropStage);
      }
    });

    // Tab 2 actions
    document.getElementById('searchInput').addEventListener('input', e => {
      state.search = e.target.value;
      renderKitchenTab();
      refreshIcons();
    });

    document.getElementById('btnPrintPrep').addEventListener('click', () => {
      if (state.kitchenView !== 'sheet') {
        state.kitchenView = 'sheet';
        renderKitchenTab();
        refreshIcons();
      }
      window.print();
    });

    document.getElementById('view-kitchen').addEventListener('click', e => {
      if (Date.now() - lastDragEndTs < 180) return;

      const dayBtn = e.target.closest('[data-kday]');
      if (dayBtn) {
        state.kitchenDay = dayBtn.dataset.kday;
        persist();
        renderKitchenTab();
        refreshIcons();
        return;
      }

      const stageBtn = e.target.closest('[data-kstage]');
      if (stageBtn) {
        state.kitchenStage = stageBtn.dataset.kstage;
        persist();
        renderKitchenTab();
        refreshIcons();
        return;
      }

      const viewBtn = e.target.closest('.seg-btn[data-view]');
      if (viewBtn) {
        state.kitchenView = viewBtn.dataset.view;
        persist();
        renderKitchenTab();
        refreshIcons();
        return;
      }

      const stepBtn = e.target.closest('[data-step-code]');
      if (stepBtn) {
        stepOrderStage(stepBtn.dataset.stepCode, Number(stepBtn.dataset.stepDir));
        return;
      }

      const clearChecks = e.target.closest('#btnClearPrepChecks');
      if (clearChecks) {
        state.checkedPrepIds = [];
        persist();
        renderKitchenTab();
        refreshIcons();
        return;
      }

      const openBtn = e.target.closest('[data-open-order]');
      if (openBtn) {
        openOrderModal(openBtn.dataset.openOrder);
      }
    });

    document.getElementById('view-kitchen').addEventListener('change', e => {
      const chk = e.target.closest('[data-prep-check]');
      if (!chk) return;
      const id = chk.dataset.prepCheck;
      const set = new Set(state.checkedPrepIds || []);
      if (chk.checked) set.add(id);
      else set.delete(id);
      state.checkedPrepIds = Array.from(set);
      persist();
      renderKitchenTab();
      refreshIcons();
    });

    // Tab 3 actions
    document.getElementById('btnNewBatch').addEventListener('click', () => openBatchModal('create'));

    document.getElementById('btnExportCsv').addEventListener('click', () => {
      const batch = getActiveBatch();
      const orders = Engine.getBatchOrders(state.orders, batch.id);
      const csv = Engine.buildBatchOrdersCsv(batch, orders, getProductMap());
      downloadBlob(`${batch.id}-orders.csv`, csv, 'text/csv;charset=utf-8;');
      toast(`Exported ${batch.id}-orders.csv (formula-safe)`);
    });

    document.getElementById('btnExportJson').addEventListener('click', () => {
      downloadBlob('dizz-production-planner-state.json', store.exportJson(state), 'application/json');
      toast('Exported full planner JSON snapshot');
    });

    document.getElementById('btnImportJson').addEventListener('click', () => {
      document.getElementById('importJsonFile').click();
    });

    document.getElementById('importJsonFile').addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          state = store.importJson(String(reader.result || ''));
          toast('Imported planner snapshot');
          render();
        } catch (err) {
          toast(err.message || 'Invalid JSON file', 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    document.getElementById('chkIncludeQueue').addEventListener('change', e => {
      state.bomIncludeQueue = e.target.checked;
      persist();
      renderBomTab();
      refreshIcons();
    });

    document.getElementById('btnCopyRestock').addEventListener('click', () => {
      const batch = getActiveBatch();
      const batchOrders = Engine.getBatchOrders(state.orders, batch.id);
      let targetOrders = state.bomScope === 'ALL_SCHEDULED'
        ? batchOrders.filter(o => Boolean(o.dayId))
        : batchOrders.filter(o => o.dayId === state.bomScope);
      if (state.bomIncludeQueue && state.bomScope === 'ALL_SCHEDULED') targetOrders = batchOrders;
      const bom = Engine.calcBomForOrders(targetOrders, getProductMap(), state.materials);
      const scopeLabel = state.bomScope === 'ALL_SCHEDULED' ? batch.id : state.bomScope;
      copyTextToClipboard(Engine.buildRestockWhatsAppText(bom.shortages, scopeLabel), 'Restock summary copied for WhatsApp');
    });

    document.getElementById('view-bom').addEventListener('click', e => {
      const actBatchBtn = e.target.closest('[data-activate-batch]');
      if (actBatchBtn) {
        setActiveBatch(actBatchBtn.dataset.activateBatch);
        return;
      }

      const editBatchBtn = e.target.closest('[data-edit-batch]');
      if (editBatchBtn) {
        openBatchModal('edit', editBatchBtn.dataset.editBatch);
        return;
      }

      const lockBtn = e.target.closest('[data-toggle-lock]');
      if (lockBtn) {
        const b = state.batches.find(x => x.id === lockBtn.dataset.toggleLock);
        if (b) {
          b.status = b.status === 'LOCKED' ? 'IN_PRODUCTION' : 'LOCKED';
          persist();
          toast(`${b.id} status -> ${b.status}`);
          render();
        }
        return;
      }

      const scopeBtn = e.target.closest('[data-bscope]');
      if (scopeBtn) {
        state.bomScope = scopeBtn.dataset.bscope;
        persist();
        renderBomTab();
        refreshIcons();
        return;
      }

      const catBtn = e.target.closest('[data-bcat]');
      if (catBtn) {
        state.bomCategory = catBtn.dataset.bcat;
        persist();
        renderBomTab();
        refreshIcons();
        return;
      }

      const editRecBtn = e.target.closest('[data-toggle-edit-recipe]');
      if (editRecBtn) {
        const pid = editRecBtn.dataset.toggleEditRecipe;
        if (editingRecipeProductId === pid) {
          editingRecipeProductId = null;
          openRecipeIds.add(pid);
        } else {
          editingRecipeProductId = pid;
          openRecipeIds.add(pid);
        }
        renderBomTab();
        refreshIcons();
      }
    });

    document.getElementById('view-bom').addEventListener('toggle', e => {
      const det = e.target.closest('details[data-recipe-pid]');
      if (!det) return;
      if (det.open) openRecipeIds.add(det.dataset.recipePid);
      else openRecipeIds.delete(det.dataset.recipePid);
    }, true);

    document.getElementById('view-bom').addEventListener('change', e => {
      const stockInp = e.target.closest('[data-stock-id]');
      if (stockInp) {
        const mat = state.materials.find(m => m.id === stockInp.dataset.stockId);
        if (mat) {
          const val = Math.max(0, Number(stockInp.value) || 0);
          mat.stock = Math.round(val * mat.div);
          persist();
          pushSheetAction('save_material_stock', { id: mat.id, stock: mat.stock });
          render();
        }
        return;
      }

      const recSlot = e.target.closest('[data-recipe-slot]');
      if (recSlot) {
        const p = state.products.find(x => x.id === recSlot.dataset.recipeSlot);
        if (p) {
          p.slots = Math.max(0.5, Number(recSlot.value) || 1);
          persist();
          pushSheetAction('save_product_spec', {
            itemVariant: p.name,
            productLine: p.line,
            slots: p.slots,
            traySize: p.traySize,
            doughUnits: p.doughUnits,
            doughGroup: p.doughGroup,
            fillingGroup: p.fillingGroup,
            bomJson: JSON.stringify(p.bom || {})
          });
          toast(`Updated slot weight for ${p.short}`);
          render();
        }
        return;
      }

      const recMat = e.target.closest('[data-recipe-mid]');
      if (recMat) {
        const p = state.products.find(x => x.id === recMat.dataset.recipePid);
        if (p && p.bom) {
          p.bom[recMat.dataset.recipeMid] = Math.max(0, Number(recMat.value) || 0);
          persist();
          pushSheetAction('save_product_spec', {
            itemVariant: p.name,
            productLine: p.line,
            slots: p.slots,
            traySize: p.traySize,
            doughUnits: p.doughUnits,
            doughGroup: p.doughGroup,
            fillingGroup: p.fillingGroup,
            bomJson: JSON.stringify(p.bom || {})
          });
          render();
        }
      }
    });

    // Order Detail Modal events
    document.getElementById('closeOrderModal').addEventListener('click', () => closeModal('orderModal'));
    document.getElementById('orderModal').addEventListener('click', e => {
      if (e.target.id === 'orderModal') {
        closeModal('orderModal');
        return;
      }
      if (!activeOrderCode) return;

      const moveBtn = e.target.closest('[data-modal-move-day]');
      if (moveBtn) {
        assignOrderToDay(activeOrderCode, moveBtn.dataset.modalMoveDay);
        return;
      }

      if (e.target.closest('#btnUnscheduleOrder')) {
        assignOrderToDay(activeOrderCode, null);
        return;
      }

      if (e.target.closest('#btnModalPrevStage')) {
        stepOrderStage(activeOrderCode, -1);
        return;
      }

      if (e.target.closest('#btnModalNextStage')) {
        stepOrderStage(activeOrderCode, 1);
        return;
      }

      if (e.target.closest('#btnModalCopyWa')) {
        const order = state.orders.find(o => o.code === activeOrderCode);
        const batch = state.batches.find(b => b.id === order.batchId) || getActiveBatch();
        const day = batch.days.find(d => d.id === order.dayId);
        copyTextToClipboard(Engine.buildOrderWhatsAppText(order, day, getProductMap()), 'Order summary copied for WhatsApp');
        return;
      }

      if (e.target.closest('#btnModalDelete')) {
        deleteOrder(activeOrderCode);
      }
    });

    // New Order Modal events
    document.getElementById('closeNewOrderModal').addEventListener('click', () => closeModal('newOrderModal'));
    document.getElementById('cancelNewOrderModal').addEventListener('click', () => closeModal('newOrderModal'));
    document.getElementById('newOrderModal').addEventListener('click', e => {
      if (e.target.id === 'newOrderModal') closeModal('newOrderModal');
    });
    document.getElementById('btnAddNewOrderLine').addEventListener('click', () => {
      draftOrderItems.push({ productId: state.products[0].id, qty: 2 });
      renderNewOrderItems();
    });

    document.getElementById('newOrderItemsList').addEventListener('change', e => {
      const prodSel = e.target.closest('[data-draft-prod]');
      if (prodSel) {
        draftOrderItems[Number(prodSel.dataset.draftProd)].productId = prodSel.value;
        renderNewOrderItems();
        return;
      }
      const qtyInp = e.target.closest('[data-draft-qty]');
      if (qtyInp) {
        draftOrderItems[Number(qtyInp.dataset.draftQty)].qty = Math.max(1, Number(qtyInp.value) || 1);
        renderNewOrderItems();
      }
    });

    document.getElementById('newOrderItemsList').addEventListener('click', e => {
      const remBtn = e.target.closest('[data-draft-remove]');
      if (!remBtn || draftOrderItems.length <= 1) return;
      draftOrderItems.splice(Number(remBtn.dataset.draftRemove), 1);
      renderNewOrderItems();
    });

    document.getElementById('newOrderForm').addEventListener('submit', e => {
      e.preventDefault();
      const batch = getActiveBatch();
      const seq = String(state.nextSeq++).padStart(4, '0');
      const dayId = document.getElementById('newOrdDay').value || null;
      const codeDate = (dayId || (batch.days[0] && batch.days[0].id) || '2026-12-15').replace(/-/g, '');
      const order = {
        code: `DBG-${codeDate}-${seq}`,
        orderKey: `DBG-${codeDate}-${seq}`,
        batchId: dayId ? batch.id : null,
        dayId,
        orderDate: new Date().toISOString().slice(0, 10),
        customer: document.getElementById('newOrdCustomer').value.trim(),
        customerType: document.getElementById('newOrdType').value,
        channel: liveSession.connected ? 'Planner' : document.getElementById('newOrdChannel').value,
        wa: document.getElementById('newOrdWa').value.trim(),
        fulfillment: document.getElementById('newOrdFulfillment').value,
        stage: 'verify_qris',
        uniqueCode: draftUniqueCode,
        preferred: dayId || 'Queue',
        notes: document.getElementById('newOrdNotes').value.trim(),
        items: draftOrderItems.map(i => ({ ...i }))
      };
      state.orders.unshift(order);
      persist();
      pushSheetAction('upsert_order_slot', {
        orderKey: order.orderKey,
        batchId: order.batchId || '',
        assignedDayId: order.dayId || '',
        customerName: order.customer,
        fulfillment: order.fulfillment,
        itemsJson: JSON.stringify(order.items),
        notes: order.notes
      });
      closeModal('newOrderModal');
      toast(`Added ${order.customer} (${order.code}) to ${dayId ? dayId : 'Incoming Queue'}`);
      render();
    });

    // Capacity Modal events
    document.getElementById('closeCapModal').addEventListener('click', () => closeModal('capacityModal'));
    document.getElementById('doneCapModalFooter').addEventListener('click', () => closeModal('capacityModal'));
    document.getElementById('capacityModal').addEventListener('click', e => {
      if (e.target.id === 'capacityModal') closeModal('capacityModal');
    });

    document.getElementById('capacityForm').addEventListener('input', e => {
      const slider = e.target.closest('[data-cap-day]');
      if (!slider) return;
      const batch = getActiveBatch();
      const day = batch.days.find(d => d.id === slider.dataset.capDay);
      if (!day) return;
      day.maxSlots = Number(slider.value);
      const batchOrders = Engine.getBatchOrders(state.orders, batch.id);
      const st = Engine.getDayStats(day, batchOrders, getProductMap());
      document.getElementById(`capVal-${day.id}`).textContent = `${day.maxSlots} slots`;
      document.getElementById(`capPct-${day.id}`).textContent = day.closed ? 'Closed' : `${st.pct}%`;
      persist();
      pushSheetAction('save_batch_days', {
        batchId: batch.id,
        title: batch.title,
        status: batch.status,
        cutoff: batch.cutoff,
        notes: batch.notes,
        days: [day]
      });
      render();
    });

    document.getElementById('capacityForm').addEventListener('click', e => {
      const btn = e.target.closest('[data-toggle-day-closed]');
      if (!btn) return;
      const batch = getActiveBatch();
      const day = batch.days.find(d => d.id === btn.dataset.toggleDayClosed);
      if (!day) return;
      day.closed = !day.closed;
      persist();
      pushSheetAction('save_batch_days', {
        batchId: batch.id,
        title: batch.title,
        status: batch.status,
        cutoff: batch.cutoff,
        notes: batch.notes,
        days: [day]
      });
      openCapacityModal();
      render();
    });

    document.getElementById('btnAddBakeDay').addEventListener('click', () => {
      const batch = getActiveBatch();
      const lastDay = batch.days[batch.days.length - 1];
      const nextBase = lastDay ? lastDay.id : '2026-12-20';
      const dt = new Date(new Date(nextBase + 'T00:00:00Z').getTime() + 86400000);
      const iso = dt.toISOString().slice(0, 10);
      const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const wk = names[dt.getUTCDay()];
      const dd = dt.getUTCDate();
      const mon = months[dt.getUTCMonth()];
      const newDay = {
        id: iso,
        short: `${wk} ${dd}`,
        full: `${wk}, ${dd} ${mon}`,
        subtitle: 'Extra Bake',
        maxSlots: 40,
        closed: false
      };
      batch.days.push(newDay);
      persist();
      pushSheetAction('save_batch_days', {
        batchId: batch.id,
        title: batch.title,
        status: batch.status,
        cutoff: batch.cutoff,
        notes: batch.notes,
        days: [newDay]
      });
      openCapacityModal();
      render();
      toast(`Added bake day ${wk} ${dd} to ${batch.id}`);
    });

    // Batch Modal events
    document.getElementById('closeBatchModal').addEventListener('click', () => closeModal('batchModal'));
    document.getElementById('cancelBatchModal').addEventListener('click', () => closeModal('batchModal'));
    document.getElementById('batchModal').addEventListener('click', e => {
      if (e.target.id === 'batchModal') closeModal('batchModal');
    });

    document.getElementById('batchForm').addEventListener('submit', e => {
      e.preventDefault();
      const id = document.getElementById('batchIdInput').value.trim();
      const title = document.getElementById('batchTitleInput').value.trim();
      const status = document.getElementById('batchStatusInput').value;
      const cutoff = document.getElementById('batchCutoffInput').value;
      const notes = document.getElementById('batchNotesInput').value.trim();

      if (batchModalMode === 'edit') {
        const b = state.batches.find(x => x.id === id);
        if (b) {
          b.title = title;
          b.status = status;
          b.cutoff = cutoff;
          b.notes = notes;
          persist();
          pushSheetAction('save_batch_days', {
            batchId: b.id,
            title: b.title,
            status: b.status,
            cutoff: b.cutoff,
            notes: b.notes,
            days: b.days
          });
          closeModal('batchModal');
          toast(`Updated batch ${b.id}`);
          render();
        }
      } else {
        if (state.batches.some(x => x.id === id)) {
          toast(`Batch code ${id} already exists.`, 'error');
          return;
        }
        const startDate = document.getElementById('batchStartDateInput').value;
        const dayCount = Math.min(7, Math.max(1, Number(document.getElementById('batchDayCountInput').value) || 7));
        const defaultCap = Math.max(16, Number(document.getElementById('batchDefaultCapInput').value) || 48);
        const newBatch = {
          id,
          title,
          status,
          cutoff,
          notes,
          days: generateDaysFromStart(startDate, dayCount, defaultCap)
        };
        state.batches.push(newBatch);
        state.activeBatchId = newBatch.id;
        state.kitchenDay = 'ALL';
        state.bomScope = 'ALL_SCHEDULED';
        state.laborDay = 'ALL';
        persist();
        pushSheetAction('save_batch_days', {
          batchId: newBatch.id,
          title: newBatch.title,
          status: newBatch.status,
          cutoff: newBatch.cutoff,
          notes: newBatch.notes,
          days: newBatch.days
        });
        closeModal('batchModal');
        toast(`Created and activated ${newBatch.id}`);
        render();
      }
    });

    // Tab 4: Team Shifts & Hours events
    document.getElementById('btnToggleRoleView').addEventListener('click', () => {
      if (liveSession.connected && !state.ownerView && liveSession.role !== 'owner') {
        toast('Staff passcode cannot switch to Owner View. Reconnect with Owner passcode.', 'error');
        return;
      }
      state.ownerView = !state.ownerView;
      persist();
      render();
      toast(state.ownerView ? 'Owner View: hourly rates & payroll visible' : 'Staff View: hourly rates & payroll hidden');
    });

    document.getElementById('recHoursInput').addEventListener('change', e => {
      const val = Math.min(1, Math.max(0.05, Number(e.target.value) || 0.28));
      state.recHoursPerSlot = Math.round(val * 100) / 100;
      persist();
      render();
      toast(`Updated labor benchmark to ${state.recHoursPerSlot}h / slot`);
    });

    document.getElementById('btnAddShift').addEventListener('click', () => openShiftModal(null));
    document.getElementById('btnManageStaff').addEventListener('click', openStaffModal);

    document.getElementById('btnClearLaborDay').addEventListener('click', () => {
      state.laborDay = 'ALL';
      persist();
      renderLaborTab();
      refreshIcons();
    });

    document.getElementById('btnCopyStaffWa').addEventListener('click', () => {
      const batch = getActiveBatch();
      const productMap = getProductMap();
      const staffMap = getStaffMap();
      const batchOrders = Engine.getBatchOrders(state.orders, batch.id);
      const batchShifts = Engine.getBatchShifts(state.shifts, batch.id);
      const dayLabors = batch.days.map(d =>
        Engine.getDayLaborStats(d, Engine.getDayStats(d, batchOrders, productMap), batchShifts, staffMap, state.recHoursPerSlot)
      );
      copyTextToClipboard(Engine.buildStaffingWhatsAppText(batch, dayLabors, staffMap), 'Weekly shift roster copied for WhatsApp');
    });

    document.getElementById('btnExportTimesheetCsv').addEventListener('click', () => {
      const batch = getActiveBatch();
      const batchShifts = Engine.getBatchShifts(state.shifts, batch.id);
      const csv = Engine.buildTimesheetCsv(batch, batchShifts, getStaffMap(), state.ownerView);
      const suffix = state.ownerView ? 'timesheet-owner' : 'timesheet-staff';
      downloadBlob(`${batch.id}-${suffix}.csv`, csv, 'text/csv;charset=utf-8;');
      toast(`Exported ${batch.id}-${suffix}.csv (formula-safe)`);
    });

    document.getElementById('view-labor').addEventListener('click', e => {
      const selDay = e.target.closest('[data-labor-select-day]');
      if (selDay) {
        state.laborDay = state.laborDay === selDay.dataset.laborSelectDay ? 'ALL' : selDay.dataset.laborSelectDay;
        persist();
        renderLaborTab();
        refreshIcons();
        return;
      }

      const fDay = e.target.closest('[data-labor-filter-day]');
      if (fDay) {
        state.laborDay = fDay.dataset.laborFilterDay;
        persist();
        renderLaborTab();
        refreshIcons();
        return;
      }

      const fStaff = e.target.closest('[data-labor-filter-staff]');
      if (fStaff) {
        state.laborStaff = state.laborStaff === fStaff.dataset.laborFilterStaff ? 'ALL' : fStaff.dataset.laborFilterStaff;
        persist();
        renderLaborTab();
        refreshIcons();
        return;
      }

      const togSt = e.target.closest('[data-toggle-shift-status]');
      if (togSt) {
        const sh = state.shifts.find(x => x.id === togSt.dataset.toggleShiftStatus);
        if (sh) {
          sh.status = sh.status === 'Worked' ? 'Planned' : 'Worked';
          persist();
          pushSheetAction('upsert_shift', sh);
          toast(`Shift marked ${sh.status}`);
          render();
        }
        return;
      }

      const editShiftBtn = e.target.closest('[data-edit-shift]');
      if (editShiftBtn) {
        openShiftModal(editShiftBtn.dataset.editShift);
        return;
      }

      const quickStaffBtn = e.target.closest('[data-quick-add-staff-shift]');
      if (quickStaffBtn) {
        openShiftModal(null, quickStaffBtn.dataset.quickAddStaffShift);
      }
    });

    // Modal 5: Shift Modal events
    document.getElementById('closeShiftModal').addEventListener('click', () => closeModal('shiftModal'));
    document.getElementById('cancelShiftModal').addEventListener('click', () => closeModal('shiftModal'));
    document.getElementById('shiftModal').addEventListener('click', e => {
      if (e.target.id === 'shiftModal') closeModal('shiftModal');
    });

    ['sfStaff', 'sfStart', 'sfEnd', 'sfOngkos'].forEach(id => {
      document.getElementById(id).addEventListener('input', () => {
        if (id === 'sfStaff' && !editingShiftId && state.ownerView) {
          const member = getStaffMap()[document.getElementById('sfStaff').value];
          document.getElementById('sfOngkos').value = member ? member.defaultOngkos : 0;
        }
        updateShiftPreview();
      });
    });

    document.getElementById('btnDeleteShift').addEventListener('click', () => {
      if (!editingShiftId) return;
      const deletedId = editingShiftId;
      state.shifts = state.shifts.filter(s => s.id !== deletedId);
      closeModal('shiftModal');
      persist();
      pushSheetAction('delete_shift', { id: deletedId });
      toast('Deleted shift entry');
      render();
    });

    document.getElementById('shiftForm').addEventListener('submit', e => {
      e.preventDefault();
      const batch = getActiveBatch();
      const existing = editingShiftId ? state.shifts.find(s => s.id === editingShiftId) : null;
      const staffId = document.getElementById('sfStaff').value;
      const member = getStaffMap()[staffId];
      const preservedOngkos = existing ? existing.ongkos : (member ? member.defaultOngkos : 0);
      const payload = {
        batchId: batch.id,
        dayId: document.getElementById('sfDay').value,
        staffId,
        start: document.getElementById('sfStart').value,
        end: document.getElementById('sfEnd').value,
        ongkos: state.ownerView ? Math.max(0, Number(document.getElementById('sfOngkos').value) || 0) : preservedOngkos,
        status: document.getElementById('sfStatus').value,
        notes: document.getElementById('sfNotes').value.trim()
      };

      let savedShift = null;
      if (editingShiftId) {
        const idx = state.shifts.findIndex(s => s.id === editingShiftId);
        if (idx !== -1) {
          state.shifts[idx] = { ...state.shifts[idx], ...payload };
          savedShift = state.shifts[idx];
        }
        toast('Updated shift entry');
      } else {
        const newId = `sh-${String(state.nextShiftSeq++).padStart(2, '0')}`;
        savedShift = { id: newId, ...payload };
        state.shifts.push(savedShift);
        toast(`Added shift for ${member ? member.name : payload.staffId}`);
      }
      closeModal('shiftModal');
      persist();
      if (savedShift) pushSheetAction('upsert_shift', savedShift);
      render();
    });

    // Modal 6: Staff Roster Modal events
    document.getElementById('closeStaffModal').addEventListener('click', () => closeModal('staffModal'));
    document.getElementById('doneStaffModal').addEventListener('click', () => closeModal('staffModal'));
    document.getElementById('staffModal').addEventListener('click', e => {
      if (e.target.id === 'staffModal') closeModal('staffModal');
    });

    document.getElementById('staffListWrap').addEventListener('change', e => {
      const rateInp = e.target.closest('[data-staff-rate]');
      if (rateInp) {
        const m = state.staff.find(x => x.id === rateInp.dataset.staffRate);
        if (m && !m.isLead) {
          m.rate = Math.max(0, Number(rateInp.value) || 0);
          persist();
          pushSheetAction('upsert_staff', m);
          render();
        }
        return;
      }
      const ongInp = e.target.closest('[data-staff-ongkos]');
      if (ongInp) {
        const m = state.staff.find(x => x.id === ongInp.dataset.staffOngkos);
        if (m) {
          m.defaultOngkos = Math.max(0, Number(ongInp.value) || 0);
          persist();
          pushSheetAction('upsert_staff', m);
          render();
        }
      }
    });

    document.getElementById('addStaffForm').addEventListener('submit', e => {
      e.preventDefault();
      const name = document.getElementById('newStaffName').value.trim();
      const role = document.getElementById('newStaffRole').value.trim() || 'Kitchen Assistant';
      const rate = state.ownerView ? Math.max(0, Number(document.getElementById('newStaffRate').value) || 0) : 0;
      const defaultOngkos = state.ownerView ? Math.max(0, Number(document.getElementById('newStaffOngkos').value) || 0) : 0;
      if (!name) return;
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'staff';
      const id = `${slug}-${Date.now().toString(36).slice(-4)}`;
      const member = { id, name, role, isLead: false, rate, defaultOngkos };
      state.staff.push(member);
      document.getElementById('newStaffName').value = '';
      persist();
      pushSheetAction('upsert_staff', member);
      renderStaffModalList();
      render();
      toast(`Added ${name} to team`);
    });

    // Modal 7: Live Google Sheet Sync events
    document.getElementById('btnSheetSync').addEventListener('click', () => {
      const statusEl = document.getElementById('sheetSyncStatus');
      const discBtn = document.getElementById('btnDisconnectSheet');
      const passInp = document.getElementById('sheetPasscodeInput');
      if (liveSession.connected) {
        statusEl.className = 'status-pill tone-sage';
        statusEl.textContent = `Connected (${liveSession.role.toUpperCase()}) · ${liveSession.syncedAt ? liveSession.syncedAt.slice(0, 19).replace('T', ' ') : 'Synced'}`;
        discBtn.hidden = false;
        passInp.value = liveSession.passcode;
      } else {
        statusEl.className = 'status-pill tone-caramel';
        statusEl.textContent = 'Currently in Demo Mode (localStorage)';
        discBtn.hidden = true;
        passInp.value = '';
      }
      document.getElementById('sheetSyncModal').hidden = false;
    });

    document.getElementById('closeSheetSyncModal').addEventListener('click', () => closeModal('sheetSyncModal'));
    document.getElementById('cancelSheetSyncModal').addEventListener('click', () => closeModal('sheetSyncModal'));
    document.getElementById('sheetSyncModal').addEventListener('click', e => {
      if (e.target.id === 'sheetSyncModal') closeModal('sheetSyncModal');
    });

    document.getElementById('btnDisconnectSheet').addEventListener('click', () => {
      liveSession = { connected: false, passcode: '', role: 'staff', syncedAt: null };
      try {
        if (window.sessionStorage) window.sessionStorage.removeItem(SESSION_PASS_KEY);
      } catch (_err) {
        // Ignore storage errors
      }
      state = store.load();
      closeModal('sheetSyncModal');
      render();
      toast('Switched back to Demo Mode (localStorage)');
    });

    document.getElementById('sheetSyncForm').addEventListener('submit', async e => {
      e.preventDefault();
      const pass = document.getElementById('sheetPasscodeInput').value.trim();
      if (!pass) return;
      const btn = document.getElementById('btnConfirmSheetSync');
      btn.disabled = true;
      btn.textContent = 'Syncing...';
      try {
        const res = await syncFromSheet(pass);
        closeModal('sheetSyncModal');
        toast(`Synced live Google Sheet (${res.role.toUpperCase()})`);
      } catch (err) {
        toast(err.message || 'Could not connect to Google Sheet.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Connect & Sync';
      }
    });

    // Escape key closes open modal
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        ['orderModal', 'newOrderModal', 'capacityModal', 'batchModal', 'shiftModal', 'staffModal', 'sheetSyncModal'].forEach(closeModal);
      }
    });
  }

  bindEvents();
  render();

  // Auto-reconnect if passcode exists in current browser tab sessionStorage
  try {
    const savedPass = window.sessionStorage ? window.sessionStorage.getItem(SESSION_PASS_KEY) : '';
    if (savedPass && CONFIG.APPS_SCRIPT_URL) {
      syncFromSheet(savedPass).catch(() => {
        // Stay in Demo Mode silently if session passcode fails
      });
    }
  } catch (_err) {
    // Ignore storage errors
  }
})();
