import { useEffect, useMemo, useState } from 'react';
import { css, cx } from '@linaria/core';
import { TypedLink, useMatched } from '@native-router/react';
import { formatUnits, numberToHex } from 'viem';

import TopNavigation from '@/components/TopNavigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Collapsible } from '@/components/ui/Collapsible';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { ErrorState, EmptyState } from '@/components/ui/ErrorState';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import { LoadingState } from '@/components/ui/LoadingState';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { RawJsonCard, type RawJsonFetcher } from '@/components/ui/RawJson';
import { linkStyle } from '@/components/ui/DataTable';
import { ExternalLinks } from '@/components/ui/ExternalLinks';
import { getChainInfo, getChainSymbol, getChainType } from '@/config/chains';
import { getExternalBlockLinks } from '@/config/externalTools';
import { chainPageInfo, chainRedirect } from '@/views/chainNav';
import { UnsupportedChainPage } from '@/views/UnsupportedChainPage';
import { useBlockByNumber } from '@/services/chainRpc';
import { finalityLabelFor, useFinalityHeads } from '@/services/blocks';
import { describeBlockProducer } from '@/util/blockRpcData';
import {
  formatBigInt,
  formatDateTime,
  formatGasString,
  formatGweiLabel,
  formatNumber,
  formatRelativeTime,
} from '@/util/format';
import { parseBlockNumberParam, parseChainIdParam } from '@/util/chainParam';
import { parseDecimalBigInt } from '@/util/strictInteger';
import { errorMessage } from '@/util/errorHandler';
import { deriveSlotEpochFromIso } from '@/util/slotEpoch';
import { createRpcClient } from '@/util/realTimeData';
import { t, useLocale } from '@/i18n';
import { computeBlockNav } from './nav';
import InternalTxnsSection from './InternalTxnsSection';

const formatBytes = (bytes?: number): string => {
  if (bytes === undefined) return 'N/A';
  return t('blocks.detail.bytes', { count: formatNumber(bytes) });
};

const FUTURE_BLOCK_POLL_INTERVAL_MS = 4_000;
const FUTURE_BLOCK_POLL_BUDGET_MS = 5 * 60_000;

const BLOB_GAS_PER_BLOB = 131_072n;

const parseBlockQuantity = (value: string): bigint | undefined =>
  parseDecimalBigInt(value.trim()) ?? undefined;

export const computeBurntFees = (baseFeePerGas: string, gasUsed: string): bigint | undefined => {
  const baseFee = parseBlockQuantity(baseFeePerGas);
  const used = parseBlockQuantity(gasUsed);
  if (baseFee === undefined || used === undefined) return undefined;
  return baseFee * used;
};

export const formatEthValue = (wei: bigint): string => formatUnits(wei, 18);

export const formatWithdrawalEth = (gwei: string): string => {
  const amount = parseBlockQuantity(gwei);
  return amount === undefined ? gwei : formatUnits(amount, 9);
};

export const blobCountFromGas = (blobGasUsed: string): number | undefined => {
  const used = parseBlockQuantity(blobGasUsed);
  if (used === undefined) return undefined;
  return Number(used / BLOB_GAS_PER_BLOB);
};

async function fetchLatestBlockNumber(chainId: number): Promise<bigint | undefined> {
  try {
    const client = await createRpcClient(chainId);
    return await client.getBlockNumber();
  } catch {
    return undefined;
  }
}

const futureBlockLinks = css`
  display: flex;
  gap: var(--haze-space-4);
  margin-top: var(--haze-space-3);
  align-items: center;
  flex-wrap: wrap;
`;

const pollStoppedNote = css`
  margin-top: var(--haze-space-3);
  font-family: var(--haze-font-sans);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
`;

const withdrawalsSection = css`
  margin-top: var(--haze-space-5);
`;

const withdrawalRowStyle = css`
  display: grid;
  grid-template-columns: 7rem minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--haze-space-3);
  padding: var(--haze-space-2) 0;
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  word-break: break-all;

  @media (max-width: 768px) {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--haze-space-1);
  }
`;

const withdrawalHeaderStyle = css`
  padding-bottom: var(--haze-space-2);
  border-bottom: 1px solid var(--haze-color-border);
  color: var(--haze-color-text-muted);
  font-family: var(--haze-font-sans);
  font-size: var(--haze-text-xs);
  text-transform: uppercase;
  letter-spacing: 0.05em;
`;

const withdrawalListStyle = css`
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 22rem;
  overflow-y: auto;

  & > li + li {
    border-top: 1px solid var(--haze-color-border);
  }
`;

const withdrawalAmountStyle = css`
  text-align: right;
  white-space: nowrap;
`;

const minerNotExposedNote = css`
  font-family: var(--haze-font-sans);
  color: var(--haze-color-text-muted);
`;

const headerRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
`;

const blockNavStyle = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-2);
`;

const blockNavButtonStyle = css`
  display: inline-flex;
  align-items: center;
  gap: var(--haze-space-1);
  padding: var(--haze-space-1) var(--haze-space-3);
  font-size: var(--haze-text-xs);
  font-family: var(--haze-font-mono);
  color: var(--haze-color-text-muted);
  background: var(--haze-color-bg-muted);
  border: 1px solid transparent;
  border-radius: var(--haze-radius-full);
  text-decoration: none;
  transition: all 0.15s ease;
  cursor: pointer;

  &:hover:not(:disabled) {
    color: var(--haze-color-text);
    background: color-mix(in srgb, var(--haze-color-primary) 10%, transparent);
    border-color: color-mix(in srgb, var(--haze-color-primary) 30%, transparent);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }
`;

const navIconProps = {
  'viewBox': '0 0 24 24',
  'fill': 'none',
  'stroke': 'currentColor',
  'strokeWidth': 2,
  'strokeLinecap': 'round',
  'strokeLinejoin': 'round',
  'aria-hidden': true,
  'focusable': 'false',
} as const;

const navIconStyle = css`
  width: 12px;
  height: 12px;
  flex: none;
`;

function ChevronLeftIcon() {
  return (
    <svg {...navIconProps} className={navIconStyle}>
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg {...navIconProps} className={navIconStyle}>
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

const detailStackStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-5);
`;

export default function BlockDetail() {
  useLocale();
  const { params, router } = useMatched();

  const currentChainId = parseChainIdParam(params.chainId) ?? 0;
  const chainInfo = getChainInfo(currentChainId);
  const blockNumberStr = params.blockNumber ?? '';
  const parsedBlockNumber = parseBlockNumberParam(blockNumberStr);
  const invalidNumber = parsedBlockNumber === null;

  const {
    data: blockInfo,
    loading,
    error,
    refetch: refetchBlock,
  } = useBlockByNumber(currentChainId, blockNumberStr);

  const [latestBlock, setLatestBlock] = useState<bigint | undefined>(undefined);
  const [headChecked, setHeadChecked] = useState(false);
  const [checkNonce, setCheckNonce] = useState(0);
  const [pollExhausted, setPollExhausted] = useState(false);

  useEffect(() => {
    setLatestBlock(undefined);
    setHeadChecked(false);
    setCheckNonce(0);
    setPollExhausted(false);
  }, [currentChainId, blockNumberStr]);

  useEffect(() => {
    if (!error || invalidNumber || headChecked) return;
    let cancelled = false;
    void fetchLatestBlockNumber(currentChainId).then(latest => {
      if (cancelled) return;
      setLatestBlock(latest);
      setHeadChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [error, invalidNumber, headChecked, currentChainId]);

  const requestedBlock = parsedBlockNumber !== null ? BigInt(parsedBlockNumber) : undefined;
  const futureBlock =
    requestedBlock !== undefined && latestBlock !== undefined && requestedBlock > latestBlock
      ? { requested: requestedBlock, latest: latestBlock }
      : undefined;

  const futurePending =
    !invalidNumber &&
    error !== undefined &&
    headChecked &&
    futureBlock !== undefined &&
    !pollExhausted;

  useEffect(() => {
    if (!futurePending) return;
    const startedAt = Date.now();
    const probe = async () => {
      const head = await fetchLatestBlockNumber(currentChainId);
      if (head === undefined) return;
      setLatestBlock(head);
      if (requestedBlock !== undefined && head >= requestedBlock) {
        void refetchBlock();
      }
      if (Date.now() - startedAt >= FUTURE_BLOCK_POLL_BUDGET_MS) {
        setPollExhausted(true);
      }
    };
    const id = setInterval(() => {
      void probe();
    }, FUTURE_BLOCK_POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [futurePending, currentChainId, requestedBlock, refetchBlock]);

  useEffect(() => {
    if (checkNonce === 0) return;
    let cancelled = false;
    void fetchLatestBlockNumber(currentChainId).then(latest => {
      if (!cancelled && latest !== undefined) setLatestBlock(latest);
    });
    return () => {
      cancelled = true;
    };
  }, [checkNonce, currentChainId]);

  const handleCheckAgain = () => {
    setCheckNonce(nonce => nonce + 1);
    void refetchBlock();
  };

  const handleChainChange = (newChainId: number) =>
    chainRedirect(router, newChainId, '', { replace: true });

  const finalityHeads = useFinalityHeads(chainInfo ? currentChainId : 0).data;
  const finalityLabel =
    parsedBlockNumber === null ? undefined : finalityLabelFor(finalityHeads, parsedBlockNumber);

  const navHead = latestBlock !== undefined ? Number(latestBlock) : null;
  const blockNav =
    parsedBlockNumber === null ? undefined : computeBlockNav(parsedBlockNumber, navHead);

  const fetchedNumber = blockInfo ? BigInt(blockInfo.number) : undefined;
  const parentNumber =
    fetchedNumber !== undefined && fetchedNumber > 0n ? fetchedNumber - 1n : undefined;

  const producer = blockInfo ? describeBlockProducer(blockInfo.miner) : undefined;

  const nativeSymbol = getChainSymbol(currentChainId);
  const burntFees = blockInfo?.baseFeePerGas
    ? computeBurntFees(blockInfo.baseFeePerGas, blockInfo.gasUsed)
    : undefined;
  const blobCount = blockInfo?.blobGasUsed ? blobCountFromGas(blockInfo.blobGasUsed) : undefined;
  const withdrawals = blockInfo?.withdrawals;
  const slotEpoch = blockInfo
    ? deriveSlotEpochFromIso(currentChainId, blockInfo.timestamp)
    : undefined;

  const blockNumberHex = blockInfo ? numberToHex(BigInt(blockInfo.number)) : undefined;
  // Resolved labels are the memo's locale inputs: a language switch yields new strings
  // and rebuilds the fetchers, while an unchanged locale keeps the same array identity.
  const rawJsonWithTxsLabel = t('blocks.detail.rawJsonWithTxs');
  const rawJsonHeaderLabel = t('blocks.detail.rawJsonHeader');
  const rawJsonFetchers = useMemo<RawJsonFetcher[]>(() => {
    if (blockNumberHex === undefined) return [];
    const loadBlock = (includeTransactions: boolean): RawJsonFetcher['load'] => {
      const load: RawJsonFetcher['load'] = async (signal?: AbortSignal) => {
        const client = await createRpcClient(currentChainId);
        return client.request(
          {
            method: 'eth_getBlockByNumber',
            params: [blockNumberHex, includeTransactions],
          },
          signal !== undefined ? { signal } : undefined,
        );
      };
      return load;
    };
    return [
      { label: rawJsonWithTxsLabel, load: loadBlock(true) },
      { label: rawJsonHeaderLabel, load: loadBlock(false) },
    ];
  }, [currentChainId, blockNumberHex, rawJsonWithTxsLabel, rawJsonHeaderLabel]);

  if (!chainInfo) {
    return (
      <UnsupportedChainPage chainId={currentChainId} onChainChange={handleChainChange} />
    );
  }

  return (
    <>
      <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
      <PageContainer>
        <div className={headerRow}>
          <PageHeader
            title={t('blocks.detail.title', { number: blockNumberStr })}
            chainInfo={chainPageInfo(currentChainId)}
          />
          {finalityLabel && (
            <Badge variant={finalityLabel === 'finalized' ? 'default' : 'info'} size="sm">
              {finalityLabel === 'finalized'
                ? t('blocks.badge.finalized')
                : t('blocks.badge.safe')}
            </Badge>
          )}
          {getChainType(currentChainId) === 'testnet' && (
            <Badge variant="warning" size="sm">
              {t('blocks.badge.testnet')}
            </Badge>
          )}
          {blockNav !== undefined && (
            <nav className={blockNavStyle} aria-label={t('blocks.nav.label')}>
              {blockNav.prev !== null ? (
                <TypedLink
                  to={`/chain/${currentChainId}/block/${blockNav.prev}`}
                  className={blockNavButtonStyle}
                  title={t('blocks.nav.prevTitle')}
                >
                  <ChevronLeftIcon />
                  {t('blocks.nav.prev')}
                </TypedLink>
              ) : (
                <button
                  type="button"
                  disabled
                  className={blockNavButtonStyle}
                  title={t('blocks.nav.genesisTitle')}
                >
                  <ChevronLeftIcon />
                  {t('blocks.nav.prev')}
                </button>
              )}
              {blockNav.next !== null ? (
                <TypedLink
                  to={`/chain/${currentChainId}/block/${blockNav.next}`}
                  className={blockNavButtonStyle}
                  title={
                    blockNav.nextUnknown
                      ? t('blocks.nav.nextUnknownTitle')
                      : t('blocks.nav.nextTitle')
                  }
                >
                  {t('blocks.nav.next')}
                  <ChevronRightIcon />
                </TypedLink>
              ) : (
                <button
                  type="button"
                  disabled
                  className={blockNavButtonStyle}
                  title={t('blocks.nav.headTitle')}
                >
                  {t('blocks.nav.next')}
                  <ChevronRightIcon />
                </button>
              )}
            </nav>
          )}
          {!invalidNumber && (
            <ExternalLinks links={getExternalBlockLinks(currentChainId, blockNumberStr)} />
          )}
        </div>

        {invalidNumber && (
          <ErrorState message={t('blocks.detail.invalidNumber', { value: blockNumberStr })} />
        )}

        {!invalidNumber && loading && <LoadingState message={t('blocks.detail.loading')} />}

        {!invalidNumber && error && !headChecked && (
          <LoadingState message={t('blocks.detail.checking')} />
        )}

        {!invalidNumber && error && !loading && headChecked && futureBlock && (
          <EmptyState
            message={t('blocks.detail.notYet', {
              requested: formatNumber(futureBlock.requested),
              latest: formatNumber(futureBlock.latest),
            })}
          >
            <div className={futureBlockLinks}>
              <Button variant="outline" size="sm" onClick={handleCheckAgain}>
                {t('blocks.detail.checkAgain')}
              </Button>
              <TypedLink
                to={`/chain/${currentChainId}/block/${futureBlock.latest.toString()}`}
                className={linkStyle}
              >
                {t('blocks.detail.viewLatest')}
              </TypedLink>
              <TypedLink to={`/chain/${currentChainId}/blocks`} className={linkStyle}>
                {t('blocks.detail.viewList')}
              </TypedLink>
            </div>
            {pollExhausted && <p className={pollStoppedNote}>{t('blocks.detail.pollStopped')}</p>}
          </EmptyState>
        )}

        {!invalidNumber && error && !loading && headChecked && !futureBlock && (
          <ErrorState
            message={errorMessage(error, t('blocks.detail.fetchFailed'))}
            onRetry={() => void refetchBlock()}
          />
        )}

        {!invalidNumber && !loading && !error && blockInfo && (
          <div className={detailStackStyle}>
            <Card>
              <CardHeader>
                <CardTitle>{t('blocks.detail.cardTitle')}</CardTitle>
              </CardHeader>
              <CardContent>
                <InfoGrid>
                  <InfoItem label={t('blocks.field.blockNumber')}>
                    {formatBigInt(BigInt(blockInfo.number))}
                  </InfoItem>
                  <InfoItem label={t('blocks.field.blockHash')}>
                    <CopyableHash value={blockInfo.hash} />
                  </InfoItem>
                  <InfoItem label={t('blocks.field.parentHash')}>
                    <CopyableHash
                      value={blockInfo.parentHash}
                      href={
                        parentNumber !== undefined
                          ? `/chain/${currentChainId}/block/${parentNumber}`
                          : undefined
                      }
                    />
                  </InfoItem>
                  <InfoItem label={t('blocks.field.timestamp')}>
                    {`${formatDateTime(blockInfo.timestamp)} (${formatRelativeTime(blockInfo.timestamp)})`}
                  </InfoItem>
                  {slotEpoch !== undefined && (
                    <InfoItem label={t('blocks.field.slotEpoch')}>
                      <span title={t('blocks.detail.slotEpochTitle')}>
                        {t('blocks.detail.slotEpochValue', {
                          slot: formatNumber(slotEpoch.slot),
                          epoch: formatNumber(slotEpoch.epoch),
                        })}
                      </span>
                    </InfoItem>
                  )}
                  <InfoItem label={t('blocks.field.miner')}>
                    {producer?.kind === 'validator' ? (
                      <CopyableHash
                        value={producer.address}
                        href={`/chain/${currentChainId}/address/${producer.address}`}
                      />
                    ) : (
                      <span className={minerNotExposedNote}>
                        {t('blocks.validatorNotExposed')}
                      </span>
                    )}
                  </InfoItem>
                  <InfoItem label={t('blocks.field.gasLimit')}>
                    {formatGasString(blockInfo.gasLimit)}
                  </InfoItem>
                  <InfoItem label={t('blocks.field.gasUsed')}>
                    {formatGasString(blockInfo.gasUsed)}
                  </InfoItem>
                  {blockInfo.baseFeePerGas && (
                    <InfoItem label={t('blocks.field.baseFee')}>
                      {formatGweiLabel(BigInt(blockInfo.baseFeePerGas))}
                    </InfoItem>
                  )}
                  {burntFees !== undefined && (
                    <InfoItem label={t('blocks.field.burntFees')}>
                      {`${formatEthValue(burntFees)} ${nativeSymbol}`}
                    </InfoItem>
                  )}
                  {blockInfo.blobGasUsed && (
                    <InfoItem label={t('blocks.field.blobGasUsed')}>
                      {blobCount !== undefined
                        ? t('blocks.detail.blobGasValue', {
                            gas: formatGasString(blockInfo.blobGasUsed),
                            count: formatNumber(blobCount),
                          })
                        : formatGasString(blockInfo.blobGasUsed)}
                    </InfoItem>
                  )}
                  {blockInfo.excessBlobGas && (
                    <InfoItem label={t('blocks.field.excessBlobGas')}>
                      {formatGasString(blockInfo.excessBlobGas)}
                    </InfoItem>
                  )}
                  <InfoItem label={t('blocks.field.txCount')}>
                    <TypedLink
                      to={`/chain/${currentChainId}/transactions`}
                      search={{ block: blockInfo.number }}
                      className={linkStyle}
                    >
                      {t('blocks.detail.viewTransactions', { count: blockInfo.transactionCount })}
                    </TypedLink>
                  </InfoItem>
                  <InfoItem label={t('blocks.field.blockSize')}>
                    {formatBytes(blockInfo.sizeBytes)}
                  </InfoItem>
                  {blockInfo.difficulty && (
                    <InfoItem label={t('blocks.field.difficulty')}>{blockInfo.difficulty}</InfoItem>
                  )}
                  {blockInfo.extraData && (
                    <InfoItem label={t('blocks.field.extraData')}>{blockInfo.extraData}</InfoItem>
                  )}
                </InfoGrid>
                {withdrawals !== undefined && withdrawals.length > 0 && (
                  <Collapsible
                    title={t('blocks.withdrawals.title', {
                      count: formatNumber(withdrawals.length),
                    })}
                    className={withdrawalsSection}
                  >
                    <div className={cx(withdrawalRowStyle, withdrawalHeaderStyle)}>
                      <span>{t('blocks.withdrawals.validator')}</span>
                      <span>{t('blocks.withdrawals.address')}</span>
                      <span className={withdrawalAmountStyle}>
                        {t('blocks.withdrawals.amount')}
                      </span>
                    </div>
                    <ul className={withdrawalListStyle}>
                      {withdrawals.map(withdrawal => (
                        <li key={withdrawal.index} className={withdrawalRowStyle}>
                          <span>{formatGasString(withdrawal.validatorIndex)}</span>
                          <TypedLink
                            to={`/chain/${currentChainId}/address/${withdrawal.address}`}
                            className={linkStyle}
                          >
                            {withdrawal.address}
                          </TypedLink>
                          <span className={withdrawalAmountStyle}>
                            {`${formatWithdrawalEth(withdrawal.amount)} ${nativeSymbol}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Collapsible>
                )}
              </CardContent>
            </Card>

            <InternalTxnsSection
              chainId={currentChainId}
              blockHash={blockInfo.hash}
              transactionCount={blockInfo.transactionCount}
            />

            <RawJsonCard
              identity={`${currentChainId}:${blockInfo.hash}`}
              title={t('blocks.detail.rawJsonTitle')}
              fetchers={rawJsonFetchers}
            />
          </div>
        )}
      </PageContainer>
    </>
  );
}
