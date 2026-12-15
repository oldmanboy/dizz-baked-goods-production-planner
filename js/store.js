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

    function load() {
      try {
        const raw = global.localStorage ? global.localStorage.getItem(storageKey) : null;
        if (!raw) return createInitialState(defaults);
        const parsed = JSON.parse(raw);
        if (!isValidState(parsed, schemaVersion)) {
          return createInitialState(defaults);
        }
        if (!parsed.batches.some(b => b.id === parsed.activeBatchId)) {
          parsed.activeBatchId = parsed.batches[0].id;
        }
        return parsed;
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
      if (!isValidState(parsed, schemaVersion)) {
        throw new Error('Invalid production planner JSON schema.');
      }
      save(parsed);
      return parsed;
    }

    return {
      load,
      save,
      reset,
      exportJson,
      importJson,
      createInitialState: () => createInitialState(defaults)
    };
  }

  global.DizzPlanner = global.DizzPlanner || {};
  global.DizzPlanner.createStore = createStore;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createStore, createInitialState };
  }
})(typeof window !== 'undefined' ? window : globalThis);
