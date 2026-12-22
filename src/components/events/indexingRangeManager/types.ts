import type { IndexingRange as StoredIndexingRange, RangeDirection } from '@/types/indexingRange';

// ISO stamps on the wire; raw test fixtures still carry Date objects.
export type IndexingRange = StoredIndexingRange<bigint, string | Date>;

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

// A would-be range that overlaps a loaded one until the user confirms.
export type OverlapGate = {
  source: 'manual' | 'quick';
  range: IndexingRange;
};
