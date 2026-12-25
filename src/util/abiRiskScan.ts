import { isRecord } from './isRecord';
import { t } from '@/i18n';
import type { MessageKey } from '@/i18n/catalog/en';

export type AbiRiskFlagId =
  'mint' | 'pausable' | 'blacklist' | 'upgradeable' | 'ownership' | 'fee-controls';

export type AbiRiskFlag = {
  id: AbiRiskFlagId;
  label: string;
  severity: 'warning' | 'info';
  detail: string;
  evidence: string[];
};

type AbiFunction = {
  name: string;
  signature: string;
  zeroInputs: boolean;
  stateMutability: string | null;
};

const MINT_NAMES = new Set(['mint', 'mintTo', 'issue', '_mint', 'safeMint']);

const BLACKLIST_NAMES = new Set([
  'blacklist',
  'addToBlacklist',
  'setBlacklist',
  'setBlacklisted',
  'removeFromBlacklist',
]);

const UPGRADEABLE_NAMES = new Set(['upgradeTo', 'upgradeToAndCall']);

const OWNERSHIP_NAMES = new Set([
  'transferOwnership',
  'claimOwnership',
  'acceptOwnership',
  'renounceOwnership',
]);

const FEE_NAMES = new Set(['setFee', 'setFees', 'setFeeRate']);

const FLAG_COPY: ReadonlyArray<{
  id: AbiRiskFlagId;
  labelKey: MessageKey;
  detailKey: MessageKey;
  severity: 'warning' | 'info';
}> = [
  {
    id: 'mint',
    labelKey: 'abiRisk.mint.label',
    severity: 'warning',
    detailKey: 'abiRisk.mint.detail',
  },
  {
    id: 'pausable',
    labelKey: 'abiRisk.pausable.label',
    severity: 'warning',
    detailKey: 'abiRisk.pausable.detail',
  },
  {
    id: 'blacklist',
    labelKey: 'abiRisk.blacklist.label',
    severity: 'warning',
    detailKey: 'abiRisk.blacklist.detail',
  },
  {
    id: 'upgradeable',
    labelKey: 'abiRisk.upgradeable.label',
    severity: 'info',
    detailKey: 'abiRisk.upgradeable.detail',
  },
  {
    id: 'ownership',
    labelKey: 'abiRisk.ownership.label',
    severity: 'info',
    detailKey: 'abiRisk.ownership.detail',
  },
  {
    id: 'fee-controls',
    labelKey: 'abiRisk.feeControls.label',
    severity: 'info',
    detailKey: 'abiRisk.feeControls.detail',
  },
];

function normalizeFunction(entry: unknown): AbiFunction | null {
  if (!isRecord(entry)) return null;
  if (entry.type !== 'function') return null;
  const { name, inputs, stateMutability } = entry;
  if (typeof name !== 'string') return null;
  if (!Array.isArray(inputs)) return null;
  const inputTypes: string[] = [];
  for (const input of inputs) {
    if (isRecord(input) && typeof input.type === 'string') {
      inputTypes.push(input.type);
    }
  }
  return {
    name,
    signature: `${name}(${inputTypes.join(',')})`,
    zeroInputs: inputs.length === 0,
    stateMutability: typeof stateMutability === 'string' ? stateMutability : null,
  };
}

function collectEvidence(
  functions: ReadonlyArray<AbiFunction>,
  matches: (fn: AbiFunction) => boolean,
): string[] {
  const seen = new Set<string>();
  const evidence: string[] = [];
  for (const fn of functions) {
    if (!matches(fn)) continue;
    if (!seen.has(fn.signature)) {
      seen.add(fn.signature);
      evidence.push(fn.signature);
    }
  }
  return evidence;
}

const hasName = (functions: ReadonlyArray<AbiFunction>, name: string): boolean =>
  functions.some(fn => fn.name === name);

export function scanAbiRisks(abi: string | unknown[]): AbiRiskFlag[] | null {
  let entries: unknown[];
  if (typeof abi === 'string') {
    if (abi.trim().length === 0) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(abi);
    } catch {
      return null;
    }
    if (!Array.isArray(parsed)) return null;
    entries = parsed;
  } else if (Array.isArray(abi)) {
    entries = abi;
  } else {
    return null;
  }
  if (entries.length === 0) return null;

  const functions: AbiFunction[] = [];
  for (const entry of entries) {
    const fn = normalizeFunction(entry);
    if (fn !== null) functions.push(fn);
  }

  const isPausablePair = (fn: AbiFunction): boolean => fn.name === 'pause' || fn.name === 'unpause';
  const isOwnership = (fn: AbiFunction): boolean =>
    OWNERSHIP_NAMES.has(fn.name) ||
    (fn.name === 'owner' &&
      fn.zeroInputs &&
      (fn.stateMutability === 'view' || fn.stateMutability === 'pure'));

  const evidenceByRule: ReadonlyArray<() => string[]> = [
    () => collectEvidence(functions, fn => MINT_NAMES.has(fn.name)),
    () =>
      hasName(functions, 'pause') && hasName(functions, 'unpause')
        ? collectEvidence(functions, isPausablePair)
        : [],
    () => collectEvidence(functions, fn => BLACKLIST_NAMES.has(fn.name)),
    () => collectEvidence(functions, fn => UPGRADEABLE_NAMES.has(fn.name)),
    () => collectEvidence(functions, isOwnership),
    () => collectEvidence(functions, fn => FEE_NAMES.has(fn.name)),
  ];

  const flags: AbiRiskFlag[] = [];
  FLAG_COPY.forEach((copy, index) => {
    const evidence = evidenceByRule[index]();
    if (evidence.length > 0) {
      flags.push({
        id: copy.id,
        severity: copy.severity,
        label: t(copy.labelKey),
        detail: t(copy.detailKey),
        evidence,
      });
    }
  });
  return flags;
}
