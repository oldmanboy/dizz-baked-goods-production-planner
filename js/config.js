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
  TINS_PER_TRAY: 5,
  TRAYS_PER_OVEN_ROUND: 2,
  MAX_ROUNDS_PER_DAY: 5,
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbwR5EELTS-wCJcFXfta66LXH7_MHpD5EqmnZwC0TRwicts4RCihcAM2RpeT2zRRMJHmCQ/exec'
};
