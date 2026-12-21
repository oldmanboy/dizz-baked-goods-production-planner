/**
 * Dizz Baked Goods — Secure & Formula-Safe Google Apps Script Bridge
 * (Unified bridge serving both dizz-baked-goods-order-recap and dizz-baked-goods-production-planner)
 *
 * SETUP / RE-DEPLOY:
 * 1. Open your Google Sheet -> Extensions -> Apps Script.
 * 2. Paste this entire file into Code.gs and Save.
 * 3. (First time only) Project Settings (gear icon) -> Script Properties -> Add:
 *      - STAFF_PASSCODE : <choose a strong passcode for staff/resellers>
 *      - OWNER_PASSCODE : <choose a separate strong passcode for owner vault>
 * 4. First deployment: Deploy -> New deployment -> Web app:
 *      - Execute as: Me (so it can read your RESTRICTED sheet)
 *      - Who has access: Anyone (requests are gated by your passcodes below)
 *    Re-deploying updates (keeps the same /exec URL):
 *      - Deploy -> Manage deployments -> Edit (pencil icon) -> Version: New version -> Deploy.
 * 5. Copy the Web App URL into js/config.js (APPS_SCRIPT_URL) if creating a new deployment.
 *
 * SAFETY GUARANTEES:
 * - Never modifies or overwrites any existing formula on the sheet.
 * - Ignores the 'Reseller ' tab completely.
 * - Ignores Daily Orders rows where Customer Type is blank or '-' (with/without quotes).
 * - Production Planner writes go ONLY to the 6 additive 'Planner *' tabs.
 * - Daily Orders Column P ('Status': Queue / Processed / Done) is read if present; new orders default to 'Queue'.
 * - Never returns Revenue Recap, Business Projection, or Staff Wages/Ongkos unless OWNER_PASSCODE matches.
 */

function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('Dizz Planner')
      .addItem('Setup Planner Tabs (Safe / Additive)', 'setupPlannerTabs')
      .addToUi();
  } catch (_err) {
    // Ignore when run outside UI context
  }
}

function getPasscodes_() {
  var props = PropertiesService.getScriptProperties();
  return {
    staff: (props.getProperty('STAFF_PASSCODE') || '').trim(),
    owner: (props.getProperty('OWNER_PASSCODE') || '').trim()
  };
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function fmtDate_(v) {
  if (!v) return '';
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(v);
}

function fmtDateTime_(v) {
  if (!v) return '';
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm");
  }
  return String(v);
}

function sanitizeCell_(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  var s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) return "'" + s;
  return s;
}

function isIgnoredCustomerType_(val) {
  if (val === null || val === undefined) return true;
  var cleaned = String(val).trim().replace(/^['"]+|['"]+$/g, '').trim();
  return cleaned === '' || cleaned === '-';
}

function hasDailyOrdersStatusCol_(sheet) {
  if (!sheet || sheet.getLastColumn() < 16) return false;
  var header = String(sheet.getRange(1, 16).getValue() || '').trim().toLowerCase();
  return header === 'status';
}

function normalizeOrderStatus_(val) {
  var map = {
    queue: 'Queue',
    processed: 'Processed',
    done: 'Done'
  };
  var key = String(val || '').trim().toLowerCase();
  return map[key] || 'Queue';
}

// =============================================================================
// Order Recap Readers
// =============================================================================

function readDailyOrders_(ss) {
  var sheet = ss.getSheetByName('Daily Orders');
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var hasStatus = hasDailyOrdersStatusCol_(sheet);
  var colCount = hasStatus ? 16 : 15;
  var values = sheet.getRange(2, 1, lastRow - 1, colCount).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    if (!r[0] && !r[4] && !r[9]) continue; // skip blank template rows
    if (isIgnoredCustomerType_(r[5])) continue; // ignore '-' or blank Customer Type
    out.push({
      row: i + 2,
      orderDate: fmtDate_(r[0]),
      deliveryDate: fmtDate_(r[1]),
      month: r[2] ? String(r[2]) : '',
      year: r[3] ? String(r[3]) : '',
      customerName: r[4] ? String(r[4]) : '',
      customerType: r[5] ? String(r[5]) : '',
      channel: r[6] ? String(r[6]) : '',
      productLine: r[7] ? String(r[7]) : '',
      sku: r[8] !== null && r[8] !== undefined ? String(r[8]) : '',
      itemVariant: r[9] ? String(r[9]) : '',
      category: r[10] ? String(r[10]) : '',
      qty: r[11] === '' ? null : r[11],
      price: r[12] === '' ? null : r[12],
      totalSales: r[13] === '' ? null : r[13],
      notes: r[14] ? String(r[14]) : '',
      status: hasStatus && r[15] ? String(r[15]).trim() : ''
    });
  }
  return out;
}

function readMasterData_(ss) {
  var sheet = ss.getSheetByName('Master Data');
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var values = sheet.getRange(2, 1, lastRow - 1, 8).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    if (!r[0] && !r[1] && !r[4]) continue;
    out.push({
      channel: String(r[0] || ''),
      sku: String(r[1] || ''),
      productLine: String(r[2] || ''),
      category: String(r[3] || ''),
      itemVariant: String(r[4] || ''),
      directPrice: typeof r[5] === 'number' ? r[5] : Number(r[5]) || 0,
      resellerPrice: typeof r[6] === 'number' ? r[6] : Number(r[6]) || 0,
      notes: String(r[7] || '')
    });
  }
  return out;
}

function readDirectOrders_(ss) {
  var sheet = ss.getSheetByName('Direct Order');
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var values = sheet.getRange(2, 1, lastRow - 1, 17).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    if (!r[0] && !r[2]) continue;
    out.push({
      row: i + 2,
      invoiceDate: fmtDate_(r[0]),
      dueDate: fmtDate_(r[1]),
      number: String(r[2] || ''),
      status: String(r[3] || ''),
      sendStatus: String(r[4] || ''),
      partnerName: String(r[5] || ''),
      currency: String(r[6] || 'Rp'),
      grandTotalRaw: String(r[7] || ''),
      productName: String(r[8] || ''),
      productDesc: String(r[9] || ''),
      quantity: r[10],
      discount: r[11],
      amountRaw: r[14]
    });
  }
  return out;
}

function readOwnerVault_(ss) {
  // Revenue Recap
  var revSheet = ss.getSheetByName('Revenue Recap');
  var revRows = [];
  var revMeta = {};
  var monthlyBreakdowns = {};
  if (revSheet) {
    var rowCount = Math.min(34, revSheet.getLastRow());
    var v = rowCount > 0 ? revSheet.getRange(1, 1, rowCount, 17).getValues() : [];
    var headerRow = v[1] || [];
    var hasNov = /^nov/i.test(String(headerRow[9] || '').trim());
    var hasDec = hasNov && /^dec/i.test(String(headerRow[10] || '').trim());
    var offset = (hasNov ? 1 : 0) + (hasDec ? 1 : 0);
    var inv1Col = 12 + offset;
    var inv2Col = 13 + offset;

    var prorateLabel = '';
    var prorateRate = '';
    var prorateEffective = '';
    var prorateDays = '';
    var prorateProfit = null;
    for (var pr = 12; pr < v.length; pr++) {
      var cellVal = v[pr] ? v[pr][inv2Col] : '';
      var cellStr = String(cellVal === null || cellVal === undefined ? '' : cellVal).trim();
      if (!cellStr) continue;
      if (/^pro-?rate\s+investor/i.test(cellStr)) {
        prorateLabel = cellStr;
        prorateRate = v[pr + 1] ? String(v[pr + 1][inv2Col] || '').trim() : '';
        prorateEffective = v[pr + 2] ? String(v[pr + 2][inv2Col] || '').trim() : '';
        prorateDays = v[pr + 3] ? String(v[pr + 3][inv2Col] || '').trim() : '';
        prorateProfit = v[pr + 5] ? v[pr + 5][inv2Col] : null;
        break;
      }
    }

    var netMarginVal = null;
    if (v[14] && v[14][10 + offset] !== '' && v[14][10 + offset] !== null) {
      netMarginVal = v[14][10 + offset];
    } else if (v[11] && v[11][10] !== '' && v[11][10] !== null) {
      netMarginVal = v[11][10];
    }

    revMeta = {
      investor1Name: String((v[0] && v[0][inv1Col]) || 'Investor 1').trim(),
      investor2Name: String((v[0] && v[0][inv2Col]) || 'Investor 2').trim(),
      netMarginRatio: netMarginVal,
      prorateLabel: prorateLabel,
      prorateRate: prorateRate,
      prorateEffective: prorateEffective,
      prorateDays: prorateDays,
      prorateProfit: prorateProfit
    };

    for (var r = 2; r <= 15 && r < v.length; r++) {
      if (!v[r][1]) continue;
      var rowType = String(v[r][1]).trim();
      revRows.push({
        type: rowType,
        apr: v[r][2], may: v[r][3], jun: v[r][4], jul: v[r][5],
        aug: v[r][6], sep: v[r][7], oct: v[r][8],
        nov: hasNov ? v[r][9] : '',
        dec: hasDec ? v[r][10] : '',
        octCost: v[r][9 + offset],
        netProfit: v[r][10 + offset],
        owner70: v[r][11 + offset],
        investor1_15: v[r][12 + offset],
        investor2_15: v[r][13 + offset]
      });
      if (rowType.toUpperCase() === 'TOTAL') break;
    }

    // Parse explicit secondary breakdown tables (e.g., November 2026 Cost & Net Profit Breakdown)
    for (var br = 15; br < v.length; br++) {
      if (String(v[br][6] || '').trim().toLowerCase() === 'type of customer') {
        var bMonthKey = String(v[br][7] || '').trim().toLowerCase().slice(0, 3);
        if (bMonthKey) {
          var bRows = [];
          for (var j = br + 1; j < v.length; j++) {
            var bType = String(v[j][6] || '').trim();
            if (!bType) break;
            bRows.push({
              type: bType,
              revenue: v[j][7],
              cost: v[j][8],
              netProfit: v[j][9],
              owner70: v[j][10],
              investor1_15: v[j][11],
              investor2_15: v[j][12]
            });
            if (bType.toUpperCase() === 'TOTAL') break;
          }
          if (bRows.length) monthlyBreakdowns[bMonthKey] = bRows;
        }
      }
    }
  }

  // Business Projection
  var bpSheet = ss.getSheetByName('Business Projection');
  var projections = { modalAwal: 35000000, years: [] };
  if (bpSheet) {
    var bp = bpSheet.getRange(1, 1, Math.min(34, bpSheet.getLastRow()), 16).getValues();
    projections.modalAwal = bp[1] ? bp[1][2] : 35000000;
    function extractYear(hdrIdx, label) {
      if (!bp[hdrIdx]) return null;
      return {
        label: label,
        months: bp[hdrIdx].slice(1, 13).map(String),
        omzet: bp[hdrIdx + 1].slice(1, 14),
        cogs: bp[hdrIdx + 2].slice(1, 14),
        netProfit: bp[hdrIdx + 3].slice(1, 14),
        owner70: bp[hdrIdx + 5].slice(1, 14),
        investor1: bp[hdrIdx + 6].slice(1, 14),
        investor2: bp[hdrIdx + 7].slice(1, 14)
      };
    }
    [extractYear(4, 'Year 1'), extractYear(14, 'Year 2'), extractYear(24, 'Year 3 (6 Mo)')].forEach(function(y) {
      if (y) projections.years.push(y);
    });
  }

  return {
    schemaVersion: 2,
    revenueRecap: revRows,
    revenueMeta: revMeta,
    monthlyBreakdowns: monthlyBreakdowns,
    projections: projections
  };
}

// =============================================================================
// Additive Production Planner Tabs (Safe Setup, Readers & Writers)
// =============================================================================

var PLANNER_TABS = {
  BATCHES: 'Planner Batches & Slots',
  QUEUE: 'Planner Order Queue',
  SPECS: 'Planner Product Specs',
  MATERIALS: 'Planner Materials',
  TEAM: 'Planner Team',
  SHIFTS: 'Planner Shifts'
};

function getOrCreateSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (sh) return { sheet: sh, created: false };
  sh = ss.insertSheet(name);
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  sh.setFrozenRows(1);
  return { sheet: sh, created: true };
}

function inferSpecForVariant_(variant, line) {
  var v = String(variant || '').toLowerCase();
  var l = String(line || '').toLowerCase();
  if (v.indexOf('ongkos') !== -1 || l.indexOf('ongkos') !== -1) {
    return { slots: 0, traySize: 1, doughUnits: 0, doughGroup: 'None', fillingGroup: 'None', loafGroup: 'None', slicesPerLoaf: 0 };
  }
  if (v.indexOf('smoked beef') !== -1) {
    return { slots: 1, traySize: 5, doughUnits: 1, doughGroup: 'Roti Sisir Sweet Dough', fillingGroup: 'Smoked Beef', loafGroup: 'RS-SMOKED-BEEF', slicesPerLoaf: 5 };
  }
  if (v.indexOf('mix box') !== -1 || v.indexOf('bundle') !== -1) {
    return { slots: 6, traySize: 5, doughUnits: 6, doughGroup: 'Roti Sisir Sweet Dough', fillingGroup: 'Mix Assorted (6 pcs)', loafGroup: 'RS-SWEET', slicesPerLoaf: 6 };
  }
  if (v.indexOf('shokupan') !== -1 || l.indexOf('shokupan') !== -1) {
    return { slots: 2.5, traySize: 5, doughUnits: 1, doughGroup: 'Shokupan Loaf Dough', fillingGroup: 'Plain Loaf', loafGroup: 'SHOKUPAN', slicesPerLoaf: 1 };
  }
  if (v.indexOf('cheese loaf') !== -1 || l.indexOf('cheese loaf') !== -1) {
    return { slots: 3, traySize: 5, doughUnits: 1, doughGroup: 'Artisan Cheese Dough', fillingGroup: 'Cheddar & Mozza Loaf', loafGroup: 'CHEESE-LOAF', slicesPerLoaf: 1 };
  }
  if (l.indexOf('hampers') !== -1 || v.indexOf('hampers') !== -1 || l.indexOf('snack') !== -1) {
    return { slots: 4, traySize: 5, doughUnits: 4, doughGroup: 'Hampers / Pastry Batch', fillingGroup: variant, loafGroup: variant, slicesPerLoaf: 1 };
  }
  return { slots: 1, traySize: 5, doughUnits: 1, doughGroup: 'Roti Sisir Sweet Dough', fillingGroup: variant.replace(/^Roti Sisir\s*/i, '') || 'Standard', loafGroup: 'RS-SWEET', slicesPerLoaf: 6 };
}

function buildSeedWeekRows_(ss) {
  var orders = readDailyOrders_(ss);
  var latestIso = '';
  for (var i = 0; i < orders.length; i++) {
    var d = orders[i].deliveryDate || orders[i].orderDate;
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d > latestIso) latestIso = d;
  }
  var base = latestIso ? new Date(latestIso + 'T00:00:00Z') : new Date();
  var dayOfWeek = base.getUTCDay(); // 0=Sun..6=Sat
  var mondayOffset = dayOfWeek === 0 ? -6 : (1 - dayOfWeek);
  var monday = new Date(base.getTime() + mondayOffset * 86400000);

  var names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var caps = [24, 32, 36, 44, 48, 56, 44];
  var subs = ['Week Start', 'Midweek', 'Midweek', 'Pre-Weekend', 'Busy Day', 'Main PO', 'Weekend'];

  var batchId = 'BATCH-' + monday.toISOString().slice(0, 7).replace('-', '') + '-W';
  var rows = [];
  for (var k = 0; k < 7; k++) {
    var dt = new Date(monday.getTime() + k * 86400000);
    var iso = dt.toISOString().slice(0, 10);
    var wk = names[dt.getUTCDay()];
    var dd = dt.getUTCDate();
    var mon = months[dt.getUTCMonth()];
    rows.push([
      batchId,
      'Active Production Week (' + monday.toISOString().slice(0, 10) + ')',
      'OPEN',
      monday.toISOString().slice(0, 10) + 'T21:00',
      iso,
      wk + ' ' + dd,
      wk + ', ' + dd + ' ' + mon,
      subs[k],
      caps[k],
      false,
      'Auto-seeded from Daily Orders week (safe additive tab)'
    ]);
  }
  return rows;
}

/**
 * Idempotent one-click setup: creates the 6 Planner * tabs ONLY if missing,
 * and safely backfills the 4 loaf/time columns on Planner Product Specs if absent.
 */
function setupPlannerTabs() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var summary = [];

  // 1. Planner Batches & Slots
  var bRes = getOrCreateSheet_(ss, PLANNER_TABS.BATCHES, [
    'Batch ID', 'Batch Title', 'Status', 'Cutoff', 'Day ID', 'Day Short',
    'Day Full', 'Subtitle', 'Max Slots', 'Closed', 'Notes'
  ]);
  if (bRes.created) {
    var weekRows = buildSeedWeekRows_(ss);
    bRes.sheet.getRange(2, 1, weekRows.length, weekRows[0].length).setValues(weekRows);
    summary.push(PLANNER_TABS.BATCHES + ' (created + ' + weekRows.length + ' days)');
  }

  // 2. Planner Order Queue
  var qRes = getOrCreateSheet_(ss, PLANNER_TABS.QUEUE, [
    'Order Key', 'Batch ID', 'Assigned Day ID', 'Customer Name',
    'Fulfillment', 'Items JSON', 'Notes', 'Updated At'
  ]);
  if (qRes.created) summary.push(PLANNER_TABS.QUEUE + ' (created)');

  // 3. Planner Product Specs
  var sRes = getOrCreateSheet_(ss, PLANNER_TABS.SPECS, [
    'Item Variant', 'Product Line', 'Oven Slots', 'Tray Size',
    'Dough Units', 'Dough Group', 'Filling Group', 'BOM JSON',
    'Loaf Group', 'Slices / Loaf', 'Proof Mins', 'Bake Mins'
  ]);
  if (sRes.created) {
    var md = readMasterData_(ss);
    var seen = {};
    var specRows = [];
    for (var i = 0; i < md.length; i++) {
      var variant = String(md[i].itemVariant || '').trim();
      var line = String(md[i].productLine || '').trim();
      if (!variant || seen[variant]) continue;
      seen[variant] = true;
      var inf = inferSpecForVariant_(variant, line);
      specRows.push([variant, line, inf.slots, inf.traySize, inf.doughUnits, inf.doughGroup, inf.fillingGroup, '{}', inf.loafGroup, inf.slicesPerLoaf, '', '']);
    }
    if (specRows.length > 0) {
      sRes.sheet.getRange(2, 1, specRows.length, 12).setValues(specRows);
    }
    summary.push(PLANNER_TABS.SPECS + ' (created + ' + specRows.length + ' SKUs)');
  } else if (sRes.sheet.getLastColumn() < 12) {
    // Safe additive backfill of Columns I:L on existing Planner Product Specs
    sRes.sheet.getRange(1, 9, 1, 4).setValues([['Loaf Group', 'Slices / Loaf', 'Proof Mins', 'Bake Mins']]).setFontWeight('bold');
    var existingRows = sRes.sheet.getLastRow() >= 2 ? sRes.sheet.getRange(2, 1, sRes.sheet.getLastRow() - 1, 2).getValues() : [];
    var extra = existingRows.map(function(er) {
      var inf2 = inferSpecForVariant_(er[0], er[1]);
      return [inf2.loafGroup, inf2.slicesPerLoaf, '', ''];
    });
    if (extra.length > 0) {
      sRes.sheet.getRange(2, 9, extra.length, 4).setValues(extra);
    }
    summary.push(PLANNER_TABS.SPECS + ' (added Columns I:L)');
  } else if (sRes.sheet.getLastRow() >= 2) {
    // Sync Smoked Beef default from legacy 6 slices/tin to 5 slices/tin without touching custom edits
    var specVals = sRes.sheet.getRange(2, 1, sRes.sheet.getLastRow() - 1, 10).getValues();
    for (var si = 0; si < specVals.length; si++) {
      var vLower = String(specVals[si][0] || '').toLowerCase();
      if (vLower.indexOf('smoked beef') !== -1 && Number(specVals[si][9]) === 6) {
        sRes.sheet.getRange(si + 2, 10).setValue(5);
        summary.push(PLANNER_TABS.SPECS + ' (Smoked Beef -> 5 slices/tin)');
      }
    }
  }

  // 4. Planner Materials
  var mRes = getOrCreateSheet_(ss, PLANNER_TABS.MATERIALS, [
    'Material ID', 'Name', 'Category', 'Unit', 'Display Unit',
    'Divisor', 'Cost Per Display', 'On-Hand Stock'
  ]);
  if (mRes.created) {
    var matRows = [
      ['flour_gold', 'High-Protein Flour', 'Base Dough', 'g', 'kg', 1000, 18000, 18000],
      ['butter_nz', 'Unsalted Butter', 'Base Dough', 'g', 'kg', 1000, 95000, 4500],
      ['sugar', 'Caster Sugar', 'Base Dough', 'g', 'kg', 1000, 17500, 8000],
      ['eggs', 'Fresh Egg Yolks', 'Base Dough', 'pcs', 'pcs', 1, 2200, 120],
      ['milk_full', 'Full Cream Milk', 'Base Dough', 'ml', 'L', 1000, 21000, 6000],
      ['yeast', 'Instant Dry Yeast', 'Base Dough', 'g', 'pack (500g)', 500, 38000, 1000],
      ['cheddar', 'Aged Cheddar & Mozza', 'Fillings & Toppings', 'g', 'kg', 1000, 115000, 2600],
      ['choco_crunch', 'Choco Malt Crunch', 'Fillings & Toppings', 'g', 'kg', 1000, 88000, 2200],
      ['smoked_beef', 'Smoked Beef Slices', 'Fillings & Toppings', 'g', 'kg', 1000, 135000, 1200],
      ['sarikaya', 'House Pandan Sarikaya Jam', 'Fillings & Toppings', 'g', 'kg', 1000, 56000, 1800],
      ['meises', 'Classic Chocolate Meises', 'Fillings & Toppings', 'g', 'kg', 1000, 62000, 2000],
      ['sleeve_sisir', 'Roti Sisir Kraft Sleeve', 'Packaging', 'pcs', 'pcs', 1, 1500, 140],
      ['box_mix6', 'Mix Box (Isi 6) Window Box', 'Packaging', 'pcs', 'pcs', 1, 4800, 40],
      ['box_loaf', 'Loaf & Shokupan Bag + Seal', 'Packaging', 'pcs', 'pcs', 1, 2200, 45]
    ];
    mRes.sheet.getRange(2, 1, matRows.length, 8).setValues(matRows);
    summary.push(PLANNER_TABS.MATERIALS + ' (created + ' + matRows.length + ' items)');
  }

  // 5. Planner Team
  var tRes = getOrCreateSheet_(ss, PLANNER_TABS.TEAM, [
    'Staff ID', 'Name', 'Role', 'Is Lead', 'Rate Per Hour', 'Default Ongkos'
  ]);
  if (tRes.created) {
    tRes.sheet.getRange(2, 1, 1, 6).setValues([['baker', 'Baker (Lead)', 'Head Baker', true, 0, 0]]);
    summary.push(PLANNER_TABS.TEAM + ' (created)');
  }

  // 6. Planner Shifts
  var shRes = getOrCreateSheet_(ss, PLANNER_TABS.SHIFTS, [
    'Shift ID', 'Batch ID', 'Tanggal', 'Staff ID', 'Start Time', 'End Time', 'Ongkos', 'Status', 'Notes'
  ]);
  if (shRes.created) summary.push(PLANNER_TABS.SHIFTS + ' (created)');

  return { ok: true, created: summary };
}

function readSheetTable_(ss, name, colCount) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  return sheet.getRange(2, 1, lastRow - 1, colCount).getValues();
}

function readPlannerPayload_(ss, isOwner) {
  var dailySheet = ss.getSheetByName('Daily Orders');
  var hasStatusColumn = hasDailyOrdersStatusCol_(dailySheet);
  var rawOrders = readDailyOrders_(ss);
  var activeOrders = hasStatusColumn
    ? rawOrders.filter(function(o) {
        var st = String(o.status || '').trim().toLowerCase();
        return st === 'queue' || st === 'processed';
      })
    : (rawOrders.length > 350 ? rawOrders.slice(rawOrders.length - 350) : rawOrders);
  var masterData = readMasterData_(ss);

  var batchRows = readSheetTable_(ss, PLANNER_TABS.BATCHES, 11).map(function(r) {
    return {
      batchId: String(r[0] || ''),
      title: String(r[1] || ''),
      status: String(r[2] || 'OPEN'),
      cutoff: fmtDateTime_(r[3]),
      dayId: fmtDate_(r[4]),
      dayShort: String(r[5] || ''),
      dayFull: String(r[6] || ''),
      subtitle: String(r[7] || ''),
      maxSlots: Number(r[8]) || 48,
      closed: r[9] === true || String(r[9]).toUpperCase() === 'TRUE',
      notes: String(r[10] || '')
    };
  }).filter(function(r) { return r.batchId && r.dayId; });

  var queueRows = readSheetTable_(ss, PLANNER_TABS.QUEUE, 8).map(function(r) {
    return {
      orderKey: String(r[0] || ''),
      batchId: String(r[1] || ''),
      assignedDayId: fmtDate_(r[2]),
      customerName: String(r[3] || ''),
      fulfillment: String(r[4] || ''),
      itemsJson: String(r[5] || ''),
      notes: String(r[6] || ''),
      updatedAt: String(r[7] || '')
    };
  }).filter(function(r) { return r.orderKey; });

  var specRows = readSheetTable_(ss, PLANNER_TABS.SPECS, 12).map(function(r) {
    return {
      itemVariant: String(r[0] || ''),
      productLine: String(r[1] || ''),
      slots: Number(r[2]) || 0,
      traySize: Number(r[3]) || 1,
      doughUnits: Number(r[4]) || 1,
      doughGroup: String(r[5] || ''),
      fillingGroup: String(r[6] || ''),
      bomJson: String(r[7] || '{}'),
      loafGroup: String(r[8] || ''),
      slicesPerLoaf: r[9] === '' || r[9] === undefined ? '' : Number(r[9]),
      proofMins: r[10] === '' || r[10] === undefined ? null : Number(r[10]),
      bakeMins: r[11] === '' || r[11] === undefined ? null : Number(r[11])
    };
  }).filter(function(r) { return r.itemVariant; });

  var materialRows = readSheetTable_(ss, PLANNER_TABS.MATERIALS, 8).map(function(r) {
    return {
      id: String(r[0] || ''),
      name: String(r[1] || ''),
      category: String(r[2] || ''),
      unit: String(r[3] || 'g'),
      displayUnit: String(r[4] || 'kg'),
      div: Number(r[5]) || 1,
      costPerDisplay: Number(r[6]) || 0,
      stock: Number(r[7]) || 0
    };
  }).filter(function(r) { return r.id; });

  var teamRows = readSheetTable_(ss, PLANNER_TABS.TEAM, 6).map(function(r) {
    return {
      id: String(r[0] || ''),
      name: String(r[1] || ''),
      role: String(r[2] || ''),
      isLead: r[3] === true || String(r[3]).toUpperCase() === 'TRUE',
      rate: isOwner ? (Number(r[4]) || 0) : 0,
      defaultOngkos: isOwner ? (Number(r[5]) || 0) : 0
    };
  }).filter(function(r) { return r.id; });

  var shiftRows = readSheetTable_(ss, PLANNER_TABS.SHIFTS, 9).map(function(r) {
    return {
      id: String(r[0] || ''),
      batchId: String(r[1] || ''),
      dayId: fmtDate_(r[2]),
      staffId: String(r[3] || ''),
      start: String(r[4] || ''),
      end: String(r[5] || ''),
      ongkos: isOwner ? (Number(r[6]) || 0) : 0,
      status: String(r[7] || 'Planned'),
      notes: String(r[8] || '')
    };
  }).filter(function(r) { return r.id; });

  return {
    hasStatusColumn: hasStatusColumn,
    dailyOrders: activeOrders,
    masterData: masterData,
    plannerBatches: batchRows,
    plannerQueue: queueRows,
    plannerSpecs: specRows,
    plannerMaterials: materialRows,
    plannerTeam: teamRows,
    plannerShifts: shiftRows
  };
}

function upsertRowByKey_(sheet, keyColIndex, keyValue, rowValues) {
  var lastRow = sheet.getLastRow();
  var clean = rowValues.map(sanitizeCell_);
  if (lastRow >= 2) {
    var keys = sheet.getRange(2, keyColIndex, lastRow - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0]) === String(keyValue)) {
        sheet.getRange(i + 2, 1, 1, clean.length).setValues([clean]);
        return;
      }
    }
  }
  sheet.appendRow(clean);
}

function deleteRowByKey_(sheet, keyColIndex, keyValue) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;
  var keys = sheet.getRange(2, keyColIndex, lastRow - 1, 1).getValues();
  for (var i = keys.length - 1; i >= 0; i--) {
    if (String(keys[i][0]) === String(keyValue)) {
      sheet.deleteRow(i + 2);
      return true;
    }
  }
  return false;
}

function syncDailyOrderStatus_(ss, orderKey, nextStatus) {
  if (!orderKey) return 0;
  var sheet = ss.getSheetByName('Daily Orders');
  if (!sheet || !hasDailyOrdersStatusCol_(sheet)) return 0;
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  var statusVal = normalizeOrderStatus_(nextStatus);
  var values = sheet.getRange(2, 1, lastRow - 1, 7).getValues(); // A:G read-only
  var updated = 0;
  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    if (isIgnoredCustomerType_(r[5])) continue;
    var cust = String(r[4] || '').trim();
    if (!cust) continue;
    var dDate = fmtDate_(r[1]) || fmtDate_(r[0]) || '';
    var ch = String(r[6] || '').trim() || 'Webapp PO';
    if ((dDate + '|' + cust + '|' + ch) === String(orderKey)) {
      sheet.getRange(i + 2, 16).setValue(statusVal); // Writes ONLY Column P (Status)
      updated++;
    }
  }
  return updated;
}

function handlePlannerAction_(ss, payload, isOwner) {
  var action = String(payload.action || '');
  var d = payload.data || {};
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (action === 'setup_tabs') {
      return setupPlannerTabs();
    }

    if (action === 'upsert_order_slot') {
      var qSheet = ss.getSheetByName(PLANNER_TABS.QUEUE);
      if (!qSheet) return { ok: false, error: 'Planner Order Queue tab missing. Run setupPlannerTabs().' };
      upsertRowByKey_(qSheet, 1, d.orderKey, [
        d.orderKey,
        d.batchId || '',
        d.assignedDayId || '',
        d.customerName || '',
        d.fulfillment || '',
        d.itemsJson || '',
        d.notes || '',
        new Date().toISOString()
      ]);
      // Two-way sync of ONLY Column P (Status) in Daily Orders
      var nextStatus = d.status ? normalizeOrderStatus_(d.status) : (d.assignedDayId ? 'Processed' : 'Queue');
      var statusUpdated = syncDailyOrderStatus_(ss, d.orderKey, nextStatus);
      return { ok: true, statusUpdated: statusUpdated };
    }

    if (action === 'save_batch_days') {
      var bSheet = ss.getSheetByName(PLANNER_TABS.BATCHES);
      if (!bSheet) return { ok: false, error: 'Planner Batches & Slots tab missing.' };
      var days = d.days || [];
      var lastRow = bSheet.getLastRow();
      var existing = lastRow >= 2 ? bSheet.getRange(2, 1, lastRow - 1, 11).getValues() : [];
      days.forEach(function(day) {
        var rowVals = [
          d.batchId, d.title || '', d.status || 'OPEN', d.cutoff || '',
          day.id, day.short, day.full, day.subtitle || '',
          Number(day.maxSlots) || 48, Boolean(day.closed), d.notes || ''
        ].map(sanitizeCell_);
        var updated = false;
        for (var i = 0; i < existing.length; i++) {
          if (String(existing[i][0]) === String(d.batchId) && fmtDate_(existing[i][4]) === String(day.id)) {
            bSheet.getRange(i + 2, 1, 1, 11).setValues([rowVals]);
            updated = true;
            break;
          }
        }
        if (!updated) bSheet.appendRow(rowVals);
      });
      return { ok: true };
    }

    if (action === 'save_material_stock') {
      var mSheet = ss.getSheetByName(PLANNER_TABS.MATERIALS);
      if (!mSheet) return { ok: false, error: 'Planner Materials tab missing.' };
      var mRows = mSheet.getLastRow() >= 2 ? mSheet.getRange(2, 1, mSheet.getLastRow() - 1, 8).getValues() : [];
      for (var mi = 0; mi < mRows.length; mi++) {
        if (String(mRows[mi][0]) === String(d.id)) {
          mSheet.getRange(mi + 2, 8).setValue(Math.max(0, Number(d.stock) || 0));
          return { ok: true };
        }
      }
      return { ok: false, error: 'Material not found: ' + d.id };
    }

    if (action === 'save_product_spec') {
      var sSheet = ss.getSheetByName(PLANNER_TABS.SPECS);
      if (!sSheet) return { ok: false, error: 'Planner Product Specs tab missing.' };
      var infSp = inferSpecForVariant_(d.itemVariant, d.productLine);
      upsertRowByKey_(sSheet, 1, d.itemVariant, [
        d.itemVariant, d.productLine || '', Number(d.slots) || 1,
        Number(d.traySize) || 1, Number(d.doughUnits) || 1,
        d.doughGroup || '', d.fillingGroup || '', d.bomJson || '{}',
        d.loafGroup || infSp.loafGroup || '',
        d.slicesPerLoaf === undefined || d.slicesPerLoaf === '' ? infSp.slicesPerLoaf : (Number(d.slicesPerLoaf) || 0),
        d.proofMins === undefined || d.proofMins === null ? '' : d.proofMins,
        d.bakeMins === undefined || d.bakeMins === null ? '' : d.bakeMins
      ]);
      return { ok: true };
    }

    if (action === 'upsert_shift') {
      var shSheet = ss.getSheetByName(PLANNER_TABS.SHIFTS);
      if (!shSheet) return { ok: false, error: 'Planner Shifts tab missing.' };
      var ongkosVal = Number(d.ongkos) || 0;
      if (!isOwner) {
        // Staff cannot overwrite existing ongkos in Staff View
        var existingRows = shSheet.getLastRow() >= 2 ? shSheet.getRange(2, 1, shSheet.getLastRow() - 1, 9).getValues() : [];
        ongkosVal = 0;
        for (var si = 0; si < existingRows.length; si++) {
          if (String(existingRows[si][0]) === String(d.id)) {
            ongkosVal = Number(existingRows[si][6]) || 0;
            break;
          }
        }
      }
      upsertRowByKey_(shSheet, 1, d.id, [
        d.id, d.batchId || '', d.dayId || '', d.staffId || '',
        d.start || '', d.end || '', ongkosVal, d.status || 'Planned', d.notes || ''
      ]);
      return { ok: true };
    }

    if (action === 'delete_shift') {
      var shDelSheet = ss.getSheetByName(PLANNER_TABS.SHIFTS);
      if (!shDelSheet) return { ok: false, error: 'Planner Shifts tab missing.' };
      deleteRowByKey_(shDelSheet, 1, d.id);
      return { ok: true };
    }

    if (action === 'upsert_staff') {
      if (!isOwner) return { ok: false, error: 'Owner passcode required to edit team rates.' };
      var tSheet = ss.getSheetByName(PLANNER_TABS.TEAM);
      if (!tSheet) return { ok: false, error: 'Planner Team tab missing.' };
      upsertRowByKey_(tSheet, 1, d.id, [
        d.id, d.name || '', d.role || 'Kitchen Assistant',
        Boolean(d.isLead), Number(d.rate) || 0, Number(d.defaultOngkos) || 0
      ]);
      return { ok: true };
    }

    return { ok: false, error: 'Unknown planner action: ' + action };
  } finally {
    lock.releaseLock();
  }
}

// =============================================================================
// HTTP Entry Points
// =============================================================================

function doGet(e) {
  var codes = getPasscodes_();
  if (!codes.staff || !codes.owner) {
    return jsonOut_({ ok: false, error: 'Server passcodes not configured in Script Properties.' });
  }
  var pass = (e && e.parameter && e.parameter.passcode ? String(e.parameter.passcode) : '').trim();
  var scope = (e && e.parameter && e.parameter.scope ? String(e.parameter.scope) : 'ops').trim();

  var isOwner = (pass === codes.owner);
  var isStaff = (pass === codes.staff) || isOwner;

  if (!isStaff) {
    return jsonOut_({ ok: false, error: 'Invalid passcode.' });
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (scope === 'vault') {
    if (!isOwner) {
      return jsonOut_({ ok: false, error: 'Owner passcode required for Investor Vault.' });
    }
    var vault = readOwnerVault_(ss);
    return jsonOut_({ ok: true, role: 'owner', vault: vault, syncedAt: new Date().toISOString() });
  }

  if (scope === 'planner') {
    return jsonOut_({
      ok: true,
      role: isOwner ? 'owner' : 'staff',
      syncedAt: new Date().toISOString(),
      planner: readPlannerPayload_(ss, isOwner)
    });
  }

  return jsonOut_({
    ok: true,
    role: isOwner ? 'owner' : 'staff',
    syncedAt: new Date().toISOString(),
    dailyOrders: readDailyOrders_(ss),
    masterData: readMasterData_(ss),
    directOrders: readDirectOrders_(ss)
  });
}

function doPost(e) {
  var codes = getPasscodes_();
  if (!codes.staff || !codes.owner) {
    return jsonOut_({ ok: false, error: 'Server passcodes not configured in Script Properties.' });
  }

  var payload = JSON.parse(e.postData.contents || '{}');
  var pass = String(payload.passcode || '').trim();
  var isOwner = (pass === codes.owner);
  var isStaff = (pass === codes.staff) || isOwner;
  if (!isStaff) {
    return jsonOut_({ ok: false, error: 'Unauthorized order submission.' });
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();

  // Additive Production Planner actions (zero writes to Daily Orders)
  if (payload.action) {
    return jsonOut_(handlePlannerAction_(ss, payload, isOwner));
  }

  // Order Recap order append (formula-safe; sets Column P Status = 'Queue' if present)
  var rows = payload.items || [];
  if (!rows.length) {
    return jsonOut_({ ok: false, error: 'No order items provided.' });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sheet = ss.getSheetByName('Daily Orders');
    var hasStatus = hasDailyOrdersStatusCol_(sheet);
    var colCount = hasStatus ? 16 : 15;
    var lastRow = sheet.getLastRow();
    var existing = lastRow >= 2 ? sheet.getRange(2, 1, lastRow - 1, colCount).getValues() : [];

    // Find first truly empty row (where Order Date, Customer, Variant are blank)
    var targetRow = lastRow + 1;
    for (var i = 0; i < existing.length; i++) {
      if (!existing[i][0] && !existing[i][4] && !existing[i][9]) {
        targetRow = i + 2;
        break;
      }
    }

    rows.forEach(function(item) {
      var values = [
        item.orderDate, item.deliveryDate, item.month, Number(item.year),
        item.customerName, item.customerType, item.channel, item.productLine,
        '', // Never overwrite SKU cell so sheet formula evaluates if present
        item.itemVariant, item.category, Number(item.qty),
        Number(item.price), Number(item.totalSales), item.notes || ''
      ];
      if (hasStatus) {
        values.push(normalizeOrderStatus_(item.status));
      }
      // Strict formula protection: skip any cell that already has a formula
      var rowRange = sheet.getRange(targetRow, 1, 1, colCount);
      var existingFormulas = rowRange.getFormulas()[0];
      for (var c = 0; c < colCount; c++) {
        if (!existingFormulas[c] && values[c] !== '') {
          sheet.getRange(targetRow, c + 1).setValue(values[c]);
        }
      }
      targetRow++;
    });

    return jsonOut_({ ok: true, added: rows.length });
  } finally {
    lock.releaseLock();
  }
}
