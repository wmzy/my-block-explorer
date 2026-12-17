// Public entry of the event-indexing backend (routes, api-app,
// reorgReconciler, EventExportService). The implementation lives in
// ./eventIndexing — one unit per module; this file only re-exports the
// public surface so every importer keeps the same path.
export {
  REORG_RECONCILE_ROW_CAP,
  reconcileReorgedEvents,
  reconcileAllReorgedEvents,
} from './eventIndexing/reorgReconcile';
export type { ReorgReconciliationResult } from './eventIndexing/reorgReconcile';
export { getIndexingStatus, getContractEvents, getEventStatistics } from './eventIndexing/eventQueries';
export { buildEventFilterConditions } from './eventIndexing/eventFilters';
export type {
  EventArgFilters,
  EventTopicFilters,
  EventQueryFilters,
} from './eventIndexing/eventFilters';
export {
  getIndexingRanges,
  deleteIndexingRange,
  updateRangeStatus,
  reconcileInterruptedRanges,
} from './eventIndexing/rangeStore';
export {
  CREATION_LOOKUP_FAILED,
  addIndexingRange,
  updateIndexingRange,
  FULL_HISTORY_GATE_BLOCKS,
  createRangeAll,
  createRangeRecent,
  createRangeFirst,
  createRangeContinue,
  createRangeCatchup,
} from './eventIndexing/indexingRanges';
export type { QuickCreateResult } from './eventIndexing/indexingRanges';
export {
  startIndexingRange,
  pauseIndexingRange,
  resumeIndexingRange,
  getActiveRangeJob,
} from './eventIndexing/rangeWalk';
