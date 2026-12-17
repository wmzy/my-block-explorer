// Type vocabulary of the IndexingRangeManager panel — the bigint range
// model plus the overlap / form-state shapes — shared by the component
// (../IndexingRangeManager.tsx) and its helper modules.

export type RangeStatus = 'pending' | 'indexing' | 'paused' | 'completed' | 'error';
export type RangeDirection = 'forward' | 'backward';

export type IndexingRange = {
  chainId: number;
  address: `0x${string}`;
  rangeId: number;
  fromBlock: bigint;
  toBlock: bigint;
  direction: RangeDirection;
  currentBlock: bigint | null;
  status: RangeStatus;
  totalEventsIndexed: number;
  errorMessage: string | null;
  priority: number;
  // ISO strings on the wire (bigintJsonResponse serializes the persisted
  // model); Date objects still arrive from raw test fixtures. Unused for
  // rendering — kept for model completeness.
  createdAt: string | Date | null;
  updatedAt: string | Date | null;
};

export type Overlap = {
  rangeId: number;
  fromBlock: bigint;
  toBlock: bigint;
  overlapStart: bigint;
  overlapEnd: bigint;
};

export type AddRangeForm = {
  fromBlock: string;
  toBlock: string;
  direction: RangeDirection;
};

export type QuickMode = 'all' | 'recent' | 'first' | 'continue' | 'catchup';

export type QuickCreateForm = {
  mode: QuickMode;
  blockCount: string;
};

// A would-be range that overlaps an already-loaded one, pending an explicit
// second click. `source` picks which form's submit button relabels to
// 'Create anyway' and which input changes reset the gate.
export type OverlapGate = {
  source: 'manual' | 'quick';
  range: IndexingRange;
};
