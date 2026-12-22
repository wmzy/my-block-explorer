export type RangeStatus = 'pending' | 'indexing' | 'paused' | 'completed' | 'error';
export type RangeDirection = 'forward' | 'backward';

// One indexing range. Defaults are the persisted model; the browser uses
// IndexingRange<bigint, string | Date> (bigintJsonResponse emits ISO stamps)
// and the plain-JSON wire row is IndexingRange<number | string, string | Date, string>.
export type IndexingRange<
  Block = bigint,
  Time = Date,
  Address = `0x${string}`,
> = {
  chainId: number;
  address: Address;
  rangeId: number;
  fromBlock: Block;
  toBlock: Block;
  direction: RangeDirection;
  currentBlock: Block | null;
  status: RangeStatus;
  totalEventsIndexed: number;
  errorMessage: string | null;
  priority: number;
  createdAt: Time | null;
  updatedAt: Time | null;
};

export type RangeOverlap = {
  rangeId: number;
  fromBlock: bigint;
  toBlock: bigint;
  overlapStart: bigint;
  overlapEnd: bigint;
};
