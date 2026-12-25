import { useState, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { css, cx } from '@linaria/core';
import type { Abi, StateOverride as ViemStateOverride } from 'viem';
import {
  functionSignature,
  parseContractFunctionsUnified,
  type EnhancedContractFunction,
} from '@/util/contractAbi';
import {
  filterFunctions,
  readContract,
  simulateContract,
  type FilterState,
  type ReadWriteFilter,
} from '@/util/contractInteraction';
import { FunctionCallForm } from './FunctionCallForm';
import { resolveRevokeTarget, type RevokeIntent } from './revokeIntent';
import { cardStyles, noticeBoxWarn, secondaryActionButton } from './styles';
import { argsKey } from './types';
import type { ContractSource } from './types';
import { describeCallError } from '@/util/paramParsing';
import { fetchContractAbi } from '@/services/contracts';
import { useInjectedProvider } from '@/util/wallet';
import { fetchDevAccounts, useDevNode } from '@/services/devNode';
import { errorMessage } from '@/util/errorHandler';
import { useDebouncedValue } from '@/util/useDebouncedQueryParam';
import { useSignaturesBatched } from '@/services/signatures';
import { buildInferredAbi } from '@/util/inferredAbi';
import { encodeGuessedCalldata, readRawContract, simulateRawContract } from '@/util/guessedCalls';
import { readAllZeroArgGetters } from '@/util/readAllGetters';
import { scanAbiRisks, type AbiRiskFlag } from '@/util/abiRiskScan';
import { useInferredContractAbi } from './useInferredContractAbi';
import { ReadAllGettersPanel, type ReadAllGettersState } from './ReadAllGettersPanel';
import { t, useLocale } from '@/i18n';
import { richMessage } from '@/i18n/rich';

const functionListStyles = css`
  .function-item {
    background: var(--haze-color-bg-subtle);
    border: 1px solid var(--haze-color-border);
    border-radius: 6px;
    padding: 12px 16px;
    margin-bottom: 8px;

    .function-signature {
      font-family:
        'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace;
      font-weight: 600;
      color: var(--haze-color-text);
      margin-bottom: 4px;
      word-break: break-all;
    }

    .function-type {
      display: inline-block;
      background: var(--haze-color-primary);
      color: var(--haze-color-text-inverse);
      font-size: 11px;
      padding: 2px 6px;
      border-radius: 3px;
      text-transform: uppercase;
    }

    &.view .function-type {
      background: var(--haze-color-success);
    }

    &.payable .function-type {
      background: var(--haze-color-warning);
    }
  }
`;

const filterControlsStyles = css`
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  padding: 16px;
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: 8px;
  margin-bottom: 20px;
`;

const filterGroupStyles = css`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const filterLabelStyles = css`
  font-size: 14px;
  font-weight: 500;
  color: var(--haze-color-text-muted);
`;

const filterSelectStyles = css`
  padding: 6px 12px;
  border: 1px solid var(--haze-color-border);
  border-radius: 4px;
  font-size: 14px;
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
`;

const filterInputStyles = css`
  padding: 6px 12px;
  border: 1px solid var(--haze-color-border);
  border-radius: 4px;
  font-size: 14px;
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  width: 150px;
`;

const resetButtonStyles = css`
  padding: 6px 12px;
  border-radius: 4px;
  font-size: 14px;
`;

const blockGroupStyles = css`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

const blockErrorStyles = css`
  flex-basis: 100%;
  font-size: 12px;
  color: var(--haze-color-danger);
`;

const facetNoteStyles = css`
  margin-bottom: 16px;
  font-size: 13px;

  div + div {
    margin-top: 6px;
  }
`;

const revokeCardStyles = css`
  margin-bottom: 20px;
  padding: 14px 16px;
  background: var(--haze-color-danger-subtle);
  border: 1px solid color-mix(in srgb, var(--haze-color-danger) 25%, transparent);
  border-radius: 8px;
  font-size: 14px;
  color: var(--haze-color-danger);

  div + div {
    margin-top: 6px;
  }
`;

const revokeTitleStyles = css`
  font-size: 15px;
  font-weight: 600;
`;

const revokeSummaryStyles = css`
  word-break: break-word;
  font-family:
    'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace;
  font-size: 12px;
`;

const revokeNoteStyles = css`
  font-size: 13px;
`;

const proxyBannerStyles = css`
  padding: 12px 16px;
  margin-bottom: 16px;
  background: var(--haze-color-info-subtle);
  border: 1px solid color-mix(in srgb, var(--haze-color-info) 25%, transparent);
  border-radius: 8px;
  font-size: 14px;
  color: var(--haze-color-info);
`;

const proxyBannerImplStyles = css`
  margin-left: 8px;
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
`;

const walletIntroStyles = css`
  margin-bottom: 16px;
  font-size: 14px;
  color: var(--haze-color-text-muted);
`;

const guessedBannerStyles = css`
  margin-bottom: 16px;
  font-size: 13px;
  line-height: 1.5;

  strong {
    font-weight: 600;
  }

  ul {
    margin: 6px 0 0 0;
    padding-left: 18px;
  }

  li + li {
    margin-top: 2px;
  }
`;

const guessedBannerNoteStyles = css`
  margin-top: 6px;
  font-size: 12px;
  color: var(--haze-color-text-muted);
`;

const inferenceLoadingHintStyles = css`
  margin-top: 8px;
  font-size: 13px;
  color: var(--haze-color-text-muted);
`;

const BLOCK_NUMBER_PATTERN = /^\d+$/;

const abiHasEntries = (raw: string | undefined): boolean => {
  if (!raw) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0;
  } catch {
    return false;
  }
};

type AbiEntry = { type?: string; name?: string; inputs?: Array<{ type?: string }> };

type FacetAbi = { address: string; abi: string | null };

type FacetAbiMerge = {
  merged: string | undefined;
  unavailable: string[];
  skippedSignatures: string[];
};

const abiEntryKey = (entry: AbiEntry): string => {
  const types = (entry.inputs ?? []).map(input => input.type ?? '').join(',');
  return `${entry.type ?? ''}:${entry.name ?? ''}(${types})`;
};

const signatureDisplay = (entry: AbiEntry): string =>
  `${entry.name ?? ''}(${(entry.inputs ?? []).map(input => input.type ?? '').join(',')})`;

const parseAbiEntries = (abi: string | null): AbiEntry[] | null => {
  if (!abi || abi.trim() === '') return null;
  try {
    const parsed: unknown = JSON.parse(abi);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(
      (entry): entry is AbiEntry =>
        typeof entry === 'object' && entry !== null && typeof (entry as AbiEntry).type === 'string',
    );
  } catch {
    return null;
  }
};

export const mergeFacetAbis = (
  base: string | undefined,
  extras: readonly FacetAbi[],
): FacetAbiMerge => {
  const mergedEntries: AbiEntry[] = [];
  const seen = new Set<string>();
  const skippedSignatures: string[] = [];
  const unavailable: string[] = [];

  const collect = (abi: string | null): boolean => {
    const entries = parseAbiEntries(abi);
    if (entries === null) return false;
    for (const entry of entries) {
      const key = abiEntryKey(entry);
      if (seen.has(key)) {
        if (entry.type === 'function') skippedSignatures.push(signatureDisplay(entry));
        continue;
      }
      seen.add(key);
      mergedEntries.push(entry);
    }
    return true;
  };

  const basePresent = parseAbiEntries(base ?? null) !== null;
  if (basePresent) collect(base ?? null);
  for (const extra of extras) {
    if (!collect(extra.abi)) unavailable.push(extra.address);
  }

  return {
    merged: basePresent || mergedEntries.length > 0 ? JSON.stringify(mergedEntries) : undefined,
    unavailable,
    skippedSignatures,
  };
};

export function ContractInteract({
  chainId,
  contractAddress,
  contractSource,
  contractTarget,
  abiOverride,
  mode = 'all',
  revoke = null,
}: {
  chainId: number;
  contractAddress: string;
  contractSource: ContractSource | null;
  contractTarget?: 'proxy' | 'impl';
  abiOverride?: string;
  mode?: 'all' | 'read' | 'write';
  revoke?: RevokeIntent | null;
}) {
  useLocale();
  const [allFunctions, setAllFunctions] = useState<EnhancedContractFunction[]>([]);
  const [loading, setLoading] = useState(true);
  const [results, setResults] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadingStates, setLoadingStates] = useState<Record<string, boolean>>({});
  const [globalBlockNumber, setGlobalBlockNumber] = useState('');
  const [blockError, setBlockError] = useState(false);
  const [filters, setFilters] = useState<FilterState>({
    readWrite: 'all',
    source: 'all',
    name: '',
  });
  const debouncedNameFilter = useDebouncedValue(filters.name, 300);

  const { probe: devNodeProbe } = useDevNode(chainId);
  const devNodeKind = devNodeProbe?.status === 'dev' ? devNodeProbe.kind : null;
  const [devAccounts, setDevAccounts] = useState<readonly string[]>([]);
  const [devAccountsError, setDevAccountsError] = useState<string | null>(null);
  const [readAllState, setReadAllState] = useState<ReadAllGettersState>({ phase: 'idle' });

  const contractIdentity = `${chainId}:${contractAddress}`;
  const contractIdentityRef = useRef(contractIdentity);
  if (contractIdentityRef.current !== contractIdentity) {
    contractIdentityRef.current = contractIdentity;
    setResults({});
    setErrors({});
    setLoadingStates({});
    setGlobalBlockNumber('');
    setBlockError(false);
    setFilters({ readWrite: 'all', source: 'all', name: '' });
    setDevAccounts([]);
    setDevAccountsError(null);
    setReadAllState({ phase: 'idle' });
  }

  const walletProvider = useInjectedProvider();

  const diamondFacets = (contractSource?.implementationAddresses ?? []).filter(
    (facet): facet is string => !!facet,
  );
  const isDiamondProxy = !!contractSource?.isProxy && diamondFacets.length > 1;
  const [facetAbis, setFacetAbis] = useState<FacetAbi[]>([]);

  const extraFacetKey = isDiamondProxy ? diamondFacets.slice(1).join(',') : '';

  const implABIString =
    contractSource?.isProxy && contractSource.implementationContract?.abi
      ? contractSource.implementationContract.abi
      : undefined;

  const facetMerge = useMemo(
    () => mergeFacetAbis(implABIString, facetAbis),
    [implABIString, facetAbis],
  );

  const resolveTargetABI = (): string | undefined => {
    const baseABI = abiOverride ?? contractSource?.abi;

    if (implABIString) {
      if (contractTarget === 'proxy') return baseABI;
      return isDiamondProxy ? facetMerge.merged : implABIString;
    }
    return baseABI;
  };

  const targetABI = resolveTargetABI();
  const hasTargetAbiEntries = abiHasEntries(targetABI);
  const inferenceAddress =
    contractTarget === 'impl' && contractSource?.implementationAddress
      ? contractSource.implementationAddress
      : contractAddress;

  const inferred = useInferredContractAbi({
    chainId,
    address: inferenceAddress,
    enabled: !hasTargetAbiEntries,
  });

  const inferredSelectors = useMemo(
    () => (inferred.status === 'ready' ? inferred.functions.map(func => func.selector) : []),
    [inferred],
  );
  const signatureOutcomes = useSignaturesBatched(inferredSelectors);
  const inferredBundle = useMemo(
    () =>
      inferred.status === 'ready'
        ? buildInferredAbi(
            inferred.functions,
            signatureOutcomes,
            contractTarget === 'proxy' ? 'proxy' : 'impl',
          )
        : null,
    [inferred, signatureOutcomes, contractTarget],
  );
  const inferredMode = !hasTargetAbiEntries;
  const effectiveAbiJson = hasTargetAbiEntries ? targetABI : inferredBundle?.abiJson;
  const effectiveFunctions = hasTargetAbiEntries
    ? allFunctions
    : (inferredBundle?.functions ?? []);

  useEffect(() => {
    if (!isDiamondProxy) {
      setFacetAbis(prev => (prev.length === 0 ? prev : []));
      return;
    }
    let cancelled = false;
    Promise.all(
      extraFacetKey
        .split(',')
        .filter(address => address !== '')
        .map(async address => ({
          address,
          abi: await fetchContractAbi(chainId, address)
            .then(response => (typeof response?.abi === 'string' ? response.abi : null))
            .catch(() => null),
        })),
    ).then(abis => {
      if (!cancelled) setFacetAbis(abis);
    });
    return () => {
      cancelled = true;
    };
  }, [chainId, isDiamondProxy, extraFacetKey]);

  useEffect(() => {
    if (contractSource?.abi || abiOverride) {
      loadContractFunctions();
    } else {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the contract data (or its merged facet ABIs) changes
  }, [chainId, contractAddress, contractSource, abiOverride, facetMerge]);

  // Unlocked / impersonated node accounts feed the "Send via node" row on write forms.
  useEffect(() => {
    if (devNodeKind === null) return;
    let cancelled = false;
    fetchDevAccounts(chainId)
      .then(accounts => {
        if (cancelled) return;
        setDevAccounts(accounts.map(account => account.address));
        setDevAccountsError(null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setDevAccounts([]);
        setDevAccountsError(errorMessage(error, t('contractInteract.unknownError')));
      });
    return () => {
      cancelled = true;
    };
  }, [chainId, devNodeKind]);

  useEffect(() => {
    setReadAllState({ phase: 'idle' });
  }, [inferenceAddress, contractTarget]);

  const decodeAbi = useMemo<Abi | undefined>(() => {
    if (!effectiveAbiJson) return undefined;
    try {
      const parsed: unknown = JSON.parse(effectiveAbiJson);
      return Array.isArray(parsed) ? (parsed as Abi) : undefined;
    } catch {
      return undefined;
    }
  }, [effectiveAbiJson]);

  const guessedRiskFlags = useMemo<AbiRiskFlag[] | null>(
    () => (inferredMode && inferredBundle ? scanAbiRisks(inferredBundle.abiJson) : null),
    [inferredMode, inferredBundle],
  );

  const revokeSelection = revoke !== null ? resolveRevokeTarget(revoke, allFunctions) : null;

  const revokeFunc = useMemo(() => {
    if (revokeSelection === null) return null;
    if (revokeSelection.source === 'verified-abi') {
      const signature = revokeSelection.call.signature;
      return (
        allFunctions.find(
          func => func.interactionType === 'write' && functionSignature(func) === signature,
        ) ?? null
      );
    }
    const [fragment] = parseContractFunctionsUnified(revokeSelection.call.fragmentAbi, undefined);
    return fragment ?? null;
  }, [revokeSelection, allFunctions]);

  const revokeCallAbi =
    revokeSelection?.source === 'standard-fragment' ? revokeSelection.call.fragmentAbi : undefined;

  const revokeDecodeAbi = useMemo<Abi | undefined>(() => {
    if (revokeSelection === null) return undefined;
    if (revokeSelection.source === 'verified-abi') return decodeAbi;
    try {
      const parsed: unknown = JSON.parse(revokeSelection.call.fragmentAbi);
      return Array.isArray(parsed) ? (parsed as Abi) : undefined;
    } catch {
      return undefined;
    }
  }, [revokeSelection, decodeAbi]);

  const handleGlobalBlockChange = (value: string) => {
    setGlobalBlockNumber(value);
    const trimmed = value.trim();
    setBlockError(trimmed !== '' && !BLOCK_NUMBER_PATTERN.test(trimmed));
  };

  const parseGlobalBlock = (): bigint | null | undefined => {
    const trimmed = globalBlockNumber.trim();
    if (trimmed === '') return undefined;
    if (!BLOCK_NUMBER_PATTERN.test(trimmed)) {
      setBlockError(true);
      return null;
    }
    return BigInt(trimmed);
  };

  const loadContractFunctions = async () => {
    try {
      setLoading(true);

      const proxyABI = abiOverride ?? contractSource?.abi;

      const effectiveImplABI = isDiamondProxy ? facetMerge.merged : implABIString;

      const functions = parseContractFunctionsUnified(proxyABI, effectiveImplABI);
      setAllFunctions(functions);
    } catch (error) {
      console.error('Failed to load contract functions:', error);
    } finally {
      setLoading(false);
    }
  };

  const callReadFunction = async (
    func: EnhancedContractFunction,
    args: unknown[],
    rawArgs: string[],
    _value?: string,
    _from?: string,
  ) => {
    const key = `${functionSignature(func)}-${argsKey(rawArgs)}-${globalBlockNumber.trim() || 'latest'}`;

    const blockOverride = parseGlobalBlock();
    if (blockOverride === null) {
      return;
    }

    try {
      if (!beginCall(key, effectiveAbiJson)) return;

      if (func.guessed) {
        const encoded = encodeGuessedCalldata(func.selector, func.inputs, args);
        if (!encoded.ok) {
          setErrors(prev => ({ ...prev, [key]: encoded.reason }));
          return;
        }
        const result = await readRawContract({
          chainId,
          contractAddress,
          data: encoded.data,
          blockNumber: blockOverride,
        });
        if (result.success) {
          setResults(prev => ({ ...prev, [key]: result.result }));
        } else {
          setErrors(prev => ({
            ...prev,
            [key]: result.error ?? t('contractInteract.unknownError'),
          }));
        }
        return;
      }

      const result = await readContract({
        chainId,
        contractAddress,
        functionName: func.name,
        args,
        abi: effectiveAbiJson,
        blockNumber: blockOverride,
      });

      if (result.success) {
        setResults(prev => ({ ...prev, [key]: result.result }));
      } else {
        setErrors(prev => ({
          ...prev,
          [key]: result.error ?? t('contractInteract.unknownError'),
        }));
      }
    } catch (error) {
      console.error('Read function call failed:', error);
      setErrors(prev => ({ ...prev, [key]: describeCallError(error, decodeAbi) }));
    } finally {
      setLoadingStates(prev => ({ ...prev, [key]: false }));
    }
  };

  // Opens a call's result slot: mark loading, clear the error, report a missing ABI.
  const beginCall = (key: string, targetABI: string | undefined): boolean => {
    setLoadingStates(prev => ({ ...prev, [key]: true }));
    setErrors(prev => ({ ...prev, [key]: '' }));
    if (!targetABI) {
      setErrors(prev => ({
        ...prev,
        [key]: t('contractInteract.abiUnavailable'),
      }));
      return false;
    }
    return true;
  };

  const simulateWriteFunction = async (
    func: EnhancedContractFunction,
    args: unknown[],
    rawArgs: string[],
    value?: string,
    from?: string,
    stateOverride?: ViemStateOverride,
    callAbi?: string,
  ) => {
    const key = `${functionSignature(func)}-${argsKey(rawArgs)}-${value ?? ''}-${from ?? ''}`;

    if (parseGlobalBlock() === null) {
      return;
    }

    try {
      const targetABI = callAbi ?? effectiveAbiJson;
      if (!beginCall(key, targetABI)) return;

      if (func.guessed && callAbi === undefined) {
        const encoded = encodeGuessedCalldata(func.selector, func.inputs, args);
        if (!encoded.ok) {
          setErrors(prev => ({ ...prev, [key]: encoded.reason }));
          return;
        }
        const result = await simulateRawContract({
          chainId,
          contractAddress,
          data: encoded.data,
          value: value !== undefined && value !== '' ? BigInt(value) : undefined,
          from,
          stateOverride,
        });
        if (result.success) {
          setResults(prev => ({
            ...prev,
            [key]: {
              result: result.result,
              ...(result.gasUsed !== undefined ? { gasUsed: result.gasUsed.toString() } : {}),
            },
          }));
        } else {
          setErrors(prev => ({
            ...prev,
            [key]: result.error ?? t('contractInteract.unknownError'),
          }));
        }
        return;
      }

      const result = await simulateContract({
        chainId,
        contractAddress,
        functionName: func.name,
        args,
        value: value ? BigInt(value) : undefined,
        from,
        abi: targetABI,
        stateOverride,
      });

      if (result.success) {
        setResults(prev => ({
          ...prev,
          [key]: {
            result: result.result,
            ...(result.gasUsed !== undefined ? { gasUsed: result.gasUsed.toString() } : {}),
          },
        }));
      } else {
        setErrors(prev => ({
          ...prev,
          [key]: result.error ?? t('contractInteract.unknownError'),
        }));
      }
    } catch (error) {
      console.error('Simulate function call failed:', error);
      setErrors(prev => ({ ...prev, [key]: describeCallError(error, decodeAbi) }));
    } finally {
      setLoadingStates(prev => ({ ...prev, [key]: false }));
    }
  };

  const handleReadAllGetters = async (getters: readonly EnhancedContractFunction[]) => {
    if (getters.length === 0) return;
    const blockOverride = parseGlobalBlock();
    if (blockOverride === null) return;
    const abi = decodeAbi;
    if (!abi) {
      setReadAllState({ phase: 'error', message: t('contractInteract.abiUnavailable') });
      return;
    }
    const blockLabel = globalBlockNumber.trim() || 'latest';
    setReadAllState({ phase: 'loading', count: getters.length });
    try {
      const outcome = await readAllZeroArgGetters({
        chainId,
        contractAddress,
        functions: getters,
        abi,
        blockNumber: blockOverride,
      });
      setReadAllState({
        phase: 'done',
        mode: outcome.mode,
        requestCount: outcome.requestCount,
        blockLabel,
        items: outcome.items,
      });
      const nextResults: Record<string, unknown> = {};
      const nextErrors: Record<string, string> = {};
      for (const item of outcome.items) {
        const key = `${functionSignature(item.func)}-${argsKey([])}-${blockLabel}`;
        if (item.outcome.status === 'success') nextResults[key] = item.outcome.value;
        else nextErrors[key] = item.outcome.reason;
      }
      setResults(prev => ({ ...prev, ...nextResults }));
      setErrors(prev => {
        const next = { ...prev };
        for (const key of Object.keys(nextResults)) delete next[key];
        return { ...next, ...nextErrors };
      });
    } catch (error) {
      setReadAllState({
        phase: 'error',
        message: errorMessage(error, t('contractInteract.unknownError')),
      });
    }
  };

  const isProxyMode = contractSource?.isProxy && !!contractSource?.implementationContract;
  const implName = contractSource?.implementationContract?.name;

  const title =
    mode === 'read'
      ? implName
        ? t('contractInteract.title.readProxyWithImpl', { impl: implName })
        : t('contractInteract.title.readProxy')
      : mode === 'write'
        ? implName
          ? t('contractInteract.title.writeProxyWithImpl', { impl: implName })
          : t('contractInteract.title.writeProxy')
        : t('contractInteract.title');

  if (loading) {
    return (
      <div className={cardStyles}>
        <h2>{title}</h2>
        <div>{t('contractInteract.loading')}</div>
      </div>
    );
  }

  const kindLabel =
    revokeSelection?.call.kind === 'erc20'
      ? 'ERC-20'
      : revokeSelection?.call.kind === 'erc721'
        ? 'ERC-721'
        : revokeSelection?.call.kind === 'erc1155'
          ? 'ERC-1155'
          : '';
  const revokeArea: ReactNode =
    revoke === null ? null : revokeSelection === null || revokeFunc === null ? (
      <div className={cardStyles} data-testid="revoke-unavailable">
        <h2>{t('contractInteract.revoke.title')}</h2>
        <div>{t('contractInteract.revoke.unavailableBody')}</div>
      </div>
    ) : (
      <div className={revokeCardStyles} data-testid="revoke-intent-card">
        <div className={revokeTitleStyles}>
          {t('contractInteract.revoke.heading', { kind: kindLabel })}
        </div>
        <div className={revokeSummaryStyles}>{revokeSelection.call.summary}</div>
        {revokeSelection.source === 'standard-fragment' ? (
          <div role="status" className={revokeNoteStyles} data-testid="revoke-standard-abi-note">
            {t('contractInteract.revoke.standardAbiNote', { kind: kindLabel })}
          </div>
        ) : (
          <div role="status" className={revokeNoteStyles} data-testid="revoke-verified-abi-note">
            {t('contractInteract.revoke.verifiedAbiNote')}
          </div>
        )}
        <FunctionCallForm
          key={`revoke-${revokeSelection.call.kind}-${revokeSelection.call.signature}`}
          func={revokeFunc}
          onCall={(func, args, rawArgs, value, from, stateOverride) =>
            void simulateWriteFunction(
              func,
              args,
              rawArgs,
              value,
              from,
              stateOverride,
              revokeCallAbi,
            )}
          results={results}
          errors={errors}
          loadingStates={loadingStates}
          chainId={chainId}
          blockNumber={globalBlockNumber}
          contractAddress={contractAddress}
          walletProvider={walletProvider}
          abi={revokeDecodeAbi}
          initialArgs={revokeSelection.call.args}
          defaultExpanded
          devNodeKind={devNodeKind}
          devAccounts={devAccounts}
        />
      </div>
    );

  if (inferredMode) {
    if (inferred.status === 'loading' || inferred.status === 'idle') {
      const loadingCard = (
        <div className={cardStyles} data-testid="abi-inference-loading">
          <h2>{title}</h2>
          {revokeArea !== null ? (
            <div>{t('contractInteract.inferred.revokeOnly')}</div>
          ) : (
            <div>{t('contractInteract.inferred.loading')}</div>
          )}
          <div className={inferenceLoadingHintStyles}>
            {t('contractInteract.inferred.guessing')}
          </div>
        </div>
      );
      return revokeArea === null ? loadingCard : <>{revokeArea}{loadingCard}</>;
    }
    if (
      inferred.status !== 'ready' ||
      inferredBundle === null ||
      inferredBundle.functions.length === 0
    ) {
      const reason =
        inferred.status === 'error'
          ? inferred.message
          : inferredBundle !== null && inferredBundle.functions.length === 0
            ? t('contractInteract.inferred.noFunctions')
            : t('contractInteract.inferred.emptyAbi');
      const errorCard =
        revokeArea === null ? (
          <div className={cardStyles}>
            <h2>{title}</h2>
            <div>{t('contractInteract.abiUnavailable')}</div>
            <div
              role="status"
              data-testid="abi-inference-error"
              className={inferenceLoadingHintStyles}
            >
              {t('contractInteract.inferred.failedWithHint', { reason })}
            </div>
          </div>
        ) : (
          <div className={cardStyles}>
            <h2>{title}</h2>
            <div>{t('contractInteract.inferred.revokeOnly')}</div>
            <div
              role="status"
              data-testid="abi-inference-error"
              className={inferenceLoadingHintStyles}
            >
              {t('contractInteract.inferred.failed', { reason })}
            </div>
          </div>
        );
      return revokeArea === null ? errorCard : <>{revokeArea}{errorCard}</>;
    }
  }

  const filteredFunctions = filterFunctions(effectiveFunctions, {
    ...filters,
    source: contractTarget ?? 'all',
    name: debouncedNameFilter,
  });

  const readAllGetters =
    filters.readWrite === 'write'
      ? []
      : filteredFunctions.filter(
          func => func.interactionType === 'read' && func.inputs.length === 0,
        );

  return (
    <>
      {revokeArea}

      {isProxyMode && (
        <div className={proxyBannerStyles}>
          {contractTarget === 'proxy'
            ? t('contractInteract.proxy.own')
            : isDiamondProxy
              ? t('contractInteract.proxy.diamond')
              : t('contractInteract.proxy.impl')}
          {!isDiamondProxy && contractSource.implementationAddress && (
            <span className={proxyBannerImplStyles}>
              {t('contractInteract.proxy.implementationLabel', {
                address: contractSource.implementationAddress,
              })}
            </span>
          )}
        </div>
      )}

      {isDiamondProxy &&
        contractTarget !== 'proxy' &&
        (facetMerge.unavailable.length > 0 || facetMerge.skippedSignatures.length > 0) && (
        <div role="status" className={cx(noticeBoxWarn, facetNoteStyles)}>
          {facetMerge.unavailable.length > 0 && (
            <div>
              {t('contractInteract.facets.unavailable', {
                list: facetMerge.unavailable.join(', '),
              })}
            </div>
          )}
          {facetMerge.skippedSignatures.length > 0 && (
            <div>
              {t('contractInteract.facets.skipped', {
                list: facetMerge.skippedSignatures.join(', '),
              })}
            </div>
          )}
        </div>
      )}

      {inferredMode && inferredBundle !== null && (
        <div
          role="status"
          className={cx(noticeBoxWarn, guessedBannerStyles)}
          data-testid="guessed-abi-banner"
        >
          <div>
            {richMessage('contractInteract.guessed.banner', {
              strong: <strong>{t('contractInteract.guessed.lead')}</strong>,
            })}
          </div>
          <div className={guessedBannerNoteStyles}>
            {t('contractInteract.guessed.resolved', {
              resolved: inferredBundle.resolvedSelectors,
              total: inferredBundle.totalSelectors,
            })}
          </div>
          {guessedRiskFlags !== null && (
            <div data-testid="guessed-abi-risk-scan">
              {guessedRiskFlags.length === 0 ? (
                <div className={guessedBannerNoteStyles}>
                  {t('contractInteract.guessed.riskNone')}
                </div>
              ) : (
                <>
                  <div>{t('contractInteract.guessed.riskHeading')}</div>
                  <ul>
                    {guessedRiskFlags.map(flag => (
                      <li key={flag.id} data-testid={`guessed-abi-risk-${flag.id}`}>
                        {flag.label} — {flag.detail} ({flag.evidence.join(', ')})
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
          {inferredBundle.functions.some(
            func => func.guessed && func.interactionType === 'write',
          ) && (
            <div className={guessedBannerNoteStyles} data-testid="guessed-write-risk-note">
              {t('contractInteract.guessed.writeRisk')}
            </div>
          )}
        </div>
      )}

      <div className={filterControlsStyles}>
        <div className={filterGroupStyles}>
          <label className={filterLabelStyles}>{t('contractInteract.filter.type')}</label>
          <select
            value={filters.readWrite}
            onChange={e =>
              setFilters(prev => ({ ...prev, readWrite: e.target.value as ReadWriteFilter }))}
            className={filterSelectStyles}
          >
            <option value="all">{t('contractInteract.filter.all')}</option>
            <option value="read">{t('contractInteract.filter.read')}</option>
            <option value="write">{t('contractInteract.filter.write')}</option>
          </select>
        </div>

        <div className={filterGroupStyles}>
          <label className={filterLabelStyles}>{t('contractInteract.filter.name')}</label>
          <input
            type="text"
            value={filters.name}
            onChange={e => setFilters(prev => ({ ...prev, name: e.target.value }))}
            placeholder={t('contractInteract.filter.namePlaceholder')}
            className={filterInputStyles}
          />
        </div>

        <div className={blockGroupStyles}>
          <label className={filterLabelStyles}>{t('contractInteract.filter.block')}</label>
          <input
            type="text"
            value={globalBlockNumber}
            onChange={e => handleGlobalBlockChange(e.target.value)}
            placeholder={t('contractInteract.filter.blockPlaceholder')}
            aria-label={t('contractInteract.filter.blockAria')}
            className={filterInputStyles}
          />
          <button
            type="button"
            onClick={() => {
              setGlobalBlockNumber('');
              setBlockError(false);
            }}
            className={cx(secondaryActionButton, resetButtonStyles)}
          >
            {t('contractInteract.filter.reset')}
          </button>
          {blockError && (
            <div role="alert" className={blockErrorStyles}>
              {t('contractInteract.blocks.invalid')}
            </div>
          )}
        </div>
      </div>

      <div className={walletIntroStyles}>
        {walletProvider === null
          ? t('contractInteract.wallet.introNoWallet')
          : t('contractInteract.wallet.introWithWallet')}
      </div>

      {devNodeKind !== null && devAccountsError !== null && (
        <div role="alert" className={walletIntroStyles} data-testid="dev-accounts-error">
          {t('contractInteract.devAccountsError', { error: devAccountsError })}
        </div>
      )}

      {readAllGetters.length > 0 && (
        <ReadAllGettersPanel
          getters={readAllGetters}
          state={readAllState}
          onReadAll={() => void handleReadAllGetters(readAllGetters)}
          chainId={chainId}
          blockLabel={globalBlockNumber.trim() || 'latest'}
        />
      )}

      {filteredFunctions.length > 0 ? (
        <div className={functionListStyles}>
          {filteredFunctions.map((func, index) => (
            <FunctionCallForm
              key={`${contractAddress}:${functionSignature(func)}-${index}`}
              func={func}
              onCall={
                func.interactionType === 'read'
                  ? callReadFunction
                  : (func, args, rawArgs, value, from, stateOverride) =>
                      void simulateWriteFunction(func, args, rawArgs, value, from, stateOverride)
              }
              results={results}
              errors={errors}
              loadingStates={loadingStates}
              chainId={chainId}
              blockNumber={globalBlockNumber}
              contractAddress={contractAddress}
              walletProvider={walletProvider}
              abi={decodeAbi}
              devNodeKind={devNodeKind}
              devAccounts={devAccounts}
            />
          ))}
        </div>
      ) : (
        <div className={cardStyles}>
          <h2>{title}</h2>
          <div>{t('contractInteract.noMatch')}</div>
        </div>
      )}
    </>
  );
}
