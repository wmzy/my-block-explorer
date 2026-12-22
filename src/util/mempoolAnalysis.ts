import type { PoolEntry } from '@/services/txpool';

const effectiveGasCap = (entry: PoolEntry): bigint | undefined =>
  entry.maxFeePerGas ?? entry.gasPrice;

const effectiveTip = (entry: PoolEntry): bigint | undefined =>
  entry.maxFeePerGas !== undefined ? entry.maxPriorityFeePerGas : undefined;

export type FeeQuartiles = {
  count: number;
  min: bigint | null;
  p25: bigint | null;
  median: bigint | null;
  max: bigint | null;
};

export type TipPercentiles = {
  count: number;
  p25: bigint | null;
  median: bigint | null;
};

export type ConflictInfo = {
  size: number;
  winnerHash: string;
  isWinner: boolean;
};

export type AnalyzedPoolEntry = PoolEntry & { conflict: ConflictInfo | null };

export type ConflictGroup = {
  from: string;
  nonce: number;
  size: number;
  winnerHash: string;
  members: AnalyzedPoolEntry[];
};

export type MempoolRenderUnit =
  { kind: 'solo'; entry: AnalyzedPoolEntry } | { kind: 'group'; group: ConflictGroup };

export type MempoolAnalysis = {
  total: number;
  distinctAccounts: number;
  conflictGroupCount: number;
  replaceableCount: number;
  eip1559Count: number;
  legacyCount: number;
  noFeeDataCount: number;
  capStats: FeeQuartiles;
  tipStats: TipPercentiles;
  entries: AnalyzedPoolEntry[];
  groups: ConflictGroup[];
  renderPlan: MempoolRenderUnit[];
};

const BIGINT_ASC = (a: bigint, b: bigint): number => (a < b ? -1 : a > b ? 1 : 0);

const pickPercentile = (sorted: bigint[], quantile: number): bigint | null => {
  if (sorted.length === 0) return null;
  return sorted[Math.floor(quantile * (sorted.length - 1))];
};

type Indexed = { entry: PoolEntry; index: number };

const likelyWinnerFirst = (a: Indexed, b: Indexed): number => {
  const capA = effectiveGasCap(a.entry);
  const capB = effectiveGasCap(b.entry);
  if (capA === undefined || capB === undefined) {
    if (capA !== capB) return capA === undefined ? 1 : -1;
  } else if (capA !== capB) {
    return capA > capB ? -1 : 1;
  }
  const tipA = effectiveTip(a.entry);
  const tipB = effectiveTip(b.entry);
  if (tipA === undefined || tipB === undefined) {
    if (tipA !== tipB) return tipA === undefined ? 1 : -1;
  } else if (tipA !== tipB) {
    return tipA > tipB ? -1 : 1;
  }
  return a.index - b.index;
};

export function analyzeMempool(entries: PoolEntry[]): MempoolAnalysis {
  const analyzed: AnalyzedPoolEntry[] = entries.map(entry => ({ ...entry, conflict: null }));

  const buckets = new Map<string, AnalyzedPoolEntry[]>();
  for (const entry of analyzed) {
    const key = `${entry.from.toLowerCase()}|${entry.nonce}`;
    const bucket = buckets.get(key);
    if (bucket === undefined) buckets.set(key, [entry]);
    else bucket.push(entry);
  }

  const groups: ConflictGroup[] = [];
  for (const bucket of buckets.values()) {
    if (bucket.length <= 1) continue;
    const ordered = bucket
      .map((entry, index) => ({ entry, index }))
      .sort(likelyWinnerFirst)
      .map(indexed => indexed.entry);
    const winnerHash = ordered[0].hash;
    const group: ConflictGroup = {
      from: bucket[0].from,
      nonce: bucket[0].nonce,
      size: bucket.length,
      winnerHash,
      members: ordered,
    };
    groups.push(group);
    for (let memberIndex = 0; memberIndex < ordered.length; memberIndex += 1) {
      ordered[memberIndex].conflict = {
        size: bucket.length,
        winnerHash,
        isWinner: memberIndex === 0,
      };
    }
  }

  const accounts = new Set<string>();
  const caps: bigint[] = [];
  const tips: bigint[] = [];
  let eip1559Count = 0;
  let legacyCount = 0;
  let noFeeDataCount = 0;
  for (const entry of analyzed) {
    accounts.add(entry.from.toLowerCase());
    if (entry.maxFeePerGas !== undefined) eip1559Count += 1;
    else if (entry.gasPrice !== undefined) legacyCount += 1;
    else noFeeDataCount += 1;
    const cap = effectiveGasCap(entry);
    if (cap !== undefined) caps.push(cap);
    const tip = effectiveTip(entry);
    if (tip !== undefined) tips.push(tip);
  }

  caps.sort(BIGINT_ASC);
  tips.sort(BIGINT_ASC);

  const groupOf = new Map<AnalyzedPoolEntry, ConflictGroup>();
  for (const group of groups) {
    for (const member of group.members) groupOf.set(member, group);
  }
  const emitted = new Set<ConflictGroup>();
  const renderPlan: MempoolRenderUnit[] = [];
  for (const entry of analyzed) {
    const group = groupOf.get(entry);
    if (group === undefined) {
      renderPlan.push({ kind: 'solo', entry });
      continue;
    }
    if (!emitted.has(group)) {
      emitted.add(group);
      renderPlan.push({ kind: 'group', group });
    }
  }

  return {
    total: analyzed.length,
    distinctAccounts: accounts.size,
    conflictGroupCount: groups.length,
    replaceableCount: analyzed.reduce((sum, entry) => (entry.conflict !== null ? sum + 1 : sum), 0),
    eip1559Count,
    legacyCount,
    noFeeDataCount,
    capStats: {
      count: caps.length,
      min: pickPercentile(caps, 0),
      p25: pickPercentile(caps, 0.25),
      median: pickPercentile(caps, 0.5),
      max: pickPercentile(caps, 1),
    },
    tipStats: {
      count: tips.length,
      p25: pickPercentile(tips, 0.25),
      median: pickPercentile(tips, 0.5),
    },
    entries: analyzed,
    groups,
    renderPlan,
  };
}
