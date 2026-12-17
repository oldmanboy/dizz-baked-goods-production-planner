// =============================================================================
// Dizz Baked Goods — Production Planner Repository (localStorage + JSON I/O)
// =============================================================================
// Mirrors the IOrderRepository abstraction pattern from dizz-baked-goods-webapp
// so swapping localStorage for Apps Script or REST API requires touching only Store.

(function (global) {
  'use strict';

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function createInitialState(defaults) {
    const cfg = global.DIZZ_PLANNER_CONFIG || {};
    return {
      schemaVersion: cfg.SCHEMA_VERSION || 3,
      activeTab: 'slots',
      activeBatchId: defaults.INITIAL_BATCHES[0].id,
      lineFilter: 'ALL',
      kitchenDay: 'ALL',
      kitchenStage: 'ALL',
      kitchenView: 'board',
      search: '',
      bomScope: 'ALL_SCHEDULED',
      bomCategory: 'ALL',
      bomIncludeQueue: false,
      laborDay: 'ALL',
      laborStaff: 'ALL',
      ownerView: true,
      recHoursPerSlot: cfg.REC_HOURS_PER_SLOT || 0.28,
      checkedPrepIds: [],
      nextSeq: 125,
      nextShiftSeq: 20,
      batches: clone(defaults.INITIAL_BATCHES),
      orders: clone(defaults.INITIAL_ORDERS),
      materials: clone(defaults.MATERIALS),
      products: clone(defaults.PRODUCTS),
      staff: clone(defaults.STAFF || []),
      shifts: clone(defaults.INITIAL_SHIFTS || [])
    };
  }

  function isValidState(parsed, expectedVersion) {
    return Boolean(
      parsed &&
      typeof parsed === 'object' &&
      parsed.schemaVersion === expectedVersion &&
      Array.isArray(parsed.batches) &&
      parsed.batches.length > 0 &&
      Array.isArray(parsed.orders) &&
      Array.isArray(parsed.materials) &&
      Array.isArray(parsed.products) &&
      Array.isArray(parsed.staff) &&
      Array.isArray(parsed.shifts)
    );
  }

  function createStore(defaults, config) {
    const storageKey = (config && config.STORAGE_KEY) || 'dizz_production_planner_v1';
    const schemaVersion = (config && config.SCHEMA_VERSION) || 3;

    function migrateState(parsed) {
      if (!parsed || typeof parsed !== 'object') return null;
      if (!Array.isArray(parsed.batches) || parsed.batches.length === 0) return null;
      if (!Array.isArray(parsed.orders)) return null;
      const base = createInitialState(defaults);
      const merged = {
        ...base,
        ...parsed,
        schemaVersion,
        materials: Array.isArray(parsed.materials) ? parsed.materials : base.materials,
        products: Array.isArray(parsed.products) ? parsed.products : base.products,
        staff: Array.isArray(parsed.staff) ? parsed.staff : base.staff,
        shifts: Array.isArray(parsed.shifts) ? parsed.shifts : base.shifts
      };
      if (!merged.batches.some(b => b.id === merged.activeBatchId)) {
        merged.activeBatchId = merged.batches[0].id;
      }
      return merged;
    }

    function load() {
      try {
        const raw = global.localStorage ? global.localStorage.getItem(storageKey) : null;
        if (!raw) return createInitialState(defaults);
        const parsed = JSON.parse(raw);
        if (isValidState(parsed, schemaVersion)) {
          if (!parsed.batches.some(b => b.id === parsed.activeBatchId)) {
            parsed.activeBatchId = parsed.batches[0].id;
          }
          return parsed;
        }
        if (parsed && Number(parsed.schemaVersion) < schemaVersion) {
          const migrated = migrateState(parsed);
          if (migrated) {
            save(migrated);
            return migrated;
          }
        }
        return createInitialState(defaults);
      } catch (_err) {
        return createInitialState(defaults);
      }
    }

    function save(state) {
      try {
        if (!global.localStorage) return false;
        global.localStorage.setItem(storageKey, JSON.stringify(state));
        return true;
      } catch (_err) {
        return false;
      }
    }

    function reset() {
      const fresh = createInitialState(defaults);
      save(fresh);
      return fresh;
    }

    function exportJson(state) {
      return JSON.stringify(state, null, 2);
    }

    function importJson(jsonText) {
      const parsed = JSON.parse(jsonText);
      const valid = isValidState(parsed, schemaVersion) ? parsed : migrateState(parsed);
      if (!valid) {
        throw new Error('Invalid production planner JSON schema.');
      }
      save(valid);
      return valid;
    }

    async function fetchLiveSheet(apiUrl, passcode) {
      if (!apiUrl) throw new Error('Apps Script URL is not configured.');
      const url = `${apiUrl}?scope=planner&passcode=${encodeURIComponent(passcode)}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Server responded with HTTP ${res.status}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Authentication failed.');
      return data;
    }

    async function postSheetAction(apiUrl, passcode, action, data) {
      if (!apiUrl) throw new Error('Apps Script URL is not configured.');
      const res = await fetch(apiUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ passcode, action, data })
      });
      if (!res.ok) throw new Error(`Server responded with HTTP ${res.status}`);
      const parsed = await res.json();
      if (!parsed || !parsed.ok) {
        throw new Error((parsed && parsed.error) || 'Sheet update failed.');
      }
      return parsed;
    }

    return {
      load,
      save,
      reset,
      exportJson,
      importJson,
      fetchLiveSheet,
      postSheetAction,
      createInitialState: () => createInitialState(defaults)
    };
  }

  global.DizzPlanner = global.DizzPlanner || {};
  global.DizzPlanner.createStore = createStore;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createStore, createInitialState };
  }
})(typeof window !== 'undefined' ? window : globalThis);
