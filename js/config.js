// =============================================================================
// Dizz Baked Goods — Production Planner Prototype Configuration
// =============================================================================
// Interactive prototype using synthetic demo data persisted in localStorage.
// Zero customer PII or private spreadsheet credentials are stored in Git.

window.DIZZ_PLANNER_CONFIG = {
  APP_TITLE: 'Dizz Baked Goods',
  APP_SUBTITLE: 'Production Planner — Day Slots, Kitchen Queue & Batch BOM',
  STORAGE_KEY: 'dizz_production_planner_v1',
  SCHEMA_VERSION: 3,
  REC_HOURS_PER_SLOT: 0.28,
  ORDER_RECAP_URL: 'https://oldmanboy.github.io/dizz-baked-goods-order-recap/',
  WEBAPP_REPO_URL: 'https://github.com/oldmanboy/dizz-baked-goods-webapp',
  APPS_SCRIPT_URL: '' // Optional hook for future merge into dizz-baked-goods-order-recap
};
