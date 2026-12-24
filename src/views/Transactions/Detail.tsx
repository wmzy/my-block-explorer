import { useMemo, useSyncExternalStore } from 'react';

import { TypedLink, useMatched } from '@native-router/react';
import type { Abi } from 'viem';

import TopNavigation from '@/components/TopNavigation';
import { CallTraceCard } from '@/views/Transactions/CallTrace';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { TxStatusBadge } from '@/components/ui/TxStatusBadge';
import { linkStyle } from '@/components/ui/DataTable';
import { ExternalLinks } from '@/components/ui/ExternalLinks';
import { ErrorState } from '@/components/ui/ErrorState';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import { LoadingState } from '@/components/ui/LoadingState';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { RawJsonCard, type RawJsonFetcher } from '@/components/ui/RawJson';
import { UnitToggle } from '@/components/ui/UnitToggle';
import { getChainInfo, getChainSymbol } from '@/config/chains';
import { t, tPlural, useLocale } from '@/i18n';
import { parseChainIdParam } from '@/util/chainParam';
import { errorMessage } from '@/util/errorHandler';
import { getExternalTxLinks } from '@/config/externalTools';
import { chainPageInfo, chainRedirect } from '@/views/chainNav';
import { UnsupportedChainPage } from '@/views/UnsupportedChainPage';
import { finalityLabelFor, useFinalityHeads } from '@/services/blocks';
import { useContractSource } from '@/services/contracts';
import { useTransactionByHash } from '@/services/chainRpc';
import { nativeAmountToUsd, useNativeUsdPrice } from '@/services/prices';
import { useLatestBlocksFeed } from '@/services/homeFeed';
import { useSignatures } from '@/services/signatures';
import { decodeSafeExecTransaction } from '@/util/safeDecode';
import {
  decodeHandleOps,
  decodeUserOperationEvents,
  entryPointVersionForAddress,
  matchUserOpResults,
} from '@/util/userOpDecode';
import { createRpcClient } from '@/util/realTimeData';
import { decodeFunctionCall, selectorOf } from '@/util/txDecode';
import { formatDateTime, formatGasPrice, formatGasString, formatNumber } from '@/util/format';
import { formatValueByUnit, getValueUnit, subscribeValueUnit } from '@/util/units';
import { UsdValue } from '@/components/ui/UsdValue';
import { AccountAbstractionCard } from './detail/AccountAbstractionCard';
import { AuthorizationsCard } from './detail/AuthorizationsCard';
import { ConfirmationCount } from './detail/ConfirmationCount';
import { EventLogEntry } from './detail/EventLogEntry';
import { FunctionCallCard } from './detail/FunctionCallCard';
import { TokenTransfersCard } from './detail/TokenTransfersCard';
import { TxNotFoundCard } from './detail/TxNotFoundCard';
import { decodeLogSignature } from './detail/logSignature';
import { RevertReasonCard } from './detail/RevertReasonCard';
import { SafeMultisigCard } from './detail/SafeMultisigCard';
import { StateDiffCard } from './detail/StateDiffCard';
import { BalanceChangesCard } from './detail/BalanceChangesCard';
import { OpcodeTraceCard } from './detail/OpcodeTraceCard';
import {
  approxHintStyle,
  blobHashListStyle,
  blobSidecarNoteStyle,
  confirmationsRowStyle,
  headerLinksRow,
  stackStyle,
  topicLinkArrowStyle,
} from './detail/styles';

const getTxTypeText = (type: number): string => {
  switch (type) {
    case 0:
      return t('transactions.detail.txType.legacy');
    case 1:
      return t('transactions.detail.txType.eip2930');
    case 2:
      return t('transactions.detail.txType.eip1559');
    case 3:
      return t('transactions.detail.txType.eip4844');
    case 4:
      return t('transactions.detail.txType.eip7702');
    default:
      return t('transactions.detail.txType.unknown', { type });
  }
};

const isTxNotFound = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) return false;
  const name = 'name' in error ? String(error.name) : '';
  const message = 'message' in error ? String(error.message) : '';
  return name === 'TransactionNotFoundError' || /not found|could not be found/i.test(message);
};

export default function TransactionDetail() {
  useLocale();
  const { params, router } = useMatched();

  const currentChainId = parseChainIdParam(params.chainId) ?? 0;
  const chainInfo = getChainInfo(currentChainId);
  const txHash = params.txHash ?? '';

  const { data: txInfo, loading, error, refetch } = useTransactionByHash(currentChainId, txHash);

  const { data: sourceResponse } = useContractSource(currentChainId, txInfo?.toAddress ?? '');

  const contractAbi = useMemo<Abi | null>(() => {
    const contractSource = sourceResponse?.contractSource as { abi?: string } | undefined;
    if (!contractSource?.abi) return null;
    try {
      return JSON.parse(contractSource.abi) as Abi;
    } catch {
      return null;
    }
  }, [sourceResponse]);

  const functionSelector = useMemo(() => selectorOf(txInfo?.inputData), [txInfo]);

  const safeExec = useMemo(
    () => (txInfo?.toAddress ? decodeSafeExecTransaction(txInfo.inputData) : null),
    [txInfo],
  );

  const safeInnerSelector = useMemo(
    () => (safeExec !== null ? selectorOf(safeExec.data) : null),
    [safeExec],
  );

  const entryPointVersion = useMemo(() => entryPointVersionForAddress(txInfo?.toAddress), [txInfo]);
  const userOpEvents = useMemo(
    () => (entryPointVersion !== null ? decodeUserOperationEvents(txInfo?.logs ?? []) : []),
    [entryPointVersion, txInfo],
  );
  const decodedUserOps = useMemo(
    () =>
      entryPointVersion !== null && txInfo?.inputData
        ? decodeHandleOps(txInfo.inputData, entryPointVersion)
        : null,
    [entryPointVersion, txInfo],
  );
  const userOpResults = useMemo(
    () => (decodedUserOps !== null ? matchUserOpResults(txInfo?.logs ?? [], decodedUserOps) : []),
    [decodedUserOps, txInfo],
  );

  const signatureSelectors = useMemo<string[]>(() => {
    if (!txInfo) return [];
    const selectors: string[] = [];
    if (functionSelector !== null) {
      const decoded =
        contractAbi !== null && txInfo.inputData !== undefined
          ? decodeFunctionCall(txInfo.inputData, contractAbi)
          : null;
      if (decoded === null) selectors.push(functionSelector);
    }
    if (safeInnerSelector !== null) selectors.push(safeInnerSelector);
    for (const log of txInfo.logs) {
      if (
        log.topics.length > 0 &&
        decodeLogSignature(log, contractAbi, txInfo.toAddress) === null
      ) {
        selectors.push(log.topics[0].toLowerCase());
      }
    }
    return [...new Set(selectors)].slice(0, 25);
  }, [txInfo, contractAbi, functionSelector, safeInnerSelector]);

  const signatureOutcomes = useSignatures(signatureSelectors);

  const headChainId = chainInfo ? currentChainId : 0;
  const finalityHeads = useFinalityHeads(headChainId).data;
  const { data: headFeed } = useLatestBlocksFeed(headChainId);

  const nativePrice = useNativeUsdPrice(currentChainId);

  const valueUnit = useSyncExternalStore(subscribeValueUnit, getValueUnit);

  const txBlockNumber = txInfo?.blockNumber ?? null;
  const finalityLabel =
    txBlockNumber === null ? undefined : finalityLabelFor(finalityHeads, Number(txBlockNumber));
  const headBlockNumber = headFeed?.latestBlockNumber;

  const rawTxLabel = t('transactions.detail.rawTransaction');
  const rawReceiptLabel = t('transactions.detail.rawReceipt');
  const receiptPendingNote = t('transactions.detail.receiptPending');

  const rawJsonFetchers = useMemo<RawJsonFetcher[]>(() => {
    const requestRaw = (method: 'eth_getTransactionByHash' | 'eth_getTransactionReceipt') => {
      const load: RawJsonFetcher['load'] = async (signal?: AbortSignal) => {
        const client = await createRpcClient(currentChainId);
        return client.request(
          { method, params: [txHash as `0x${string}`] },
          signal !== undefined ? { signal } : undefined,
        );
      };
      return load;
    };
    return [
      {
        label: rawTxLabel,
        load: requestRaw('eth_getTransactionByHash'),
      },
      {
        label: rawReceiptLabel,
        load: requestRaw('eth_getTransactionReceipt'),
        note: txBlockNumber === null ? receiptPendingNote : undefined,
      },
    ];
  }, [currentChainId, txHash, txBlockNumber, rawTxLabel, rawReceiptLabel, receiptPendingNote]);

  const handleChainChange = (newChainId: number) =>
    chainRedirect(router, newChainId, `/tx/${txHash}`, { replace: true });

  if (!chainInfo) {
    return (
      <UnsupportedChainPage chainId={currentChainId} onChainChange={handleChainChange} />
    );
  }

  const nativeDecimals = chainInfo.nativeCurrency?.decimals;
  const valueChain = { decimals: nativeDecimals ?? 18, symbol: getChainSymbol(currentChainId) };

  const feeRate = txInfo?.effectiveGasPrice ?? txInfo?.gasPrice;
  const txFeeWei = txInfo?.gasUsed && feeRate ? BigInt(txInfo.gasUsed) * BigInt(feeRate) : null;

  return (
    <>
      <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
      <PageContainer>
        <div className={headerLinksRow}>
          <PageHeader
            title={t('transactions.detail.title')}
            chainInfo={chainPageInfo(currentChainId)}
          />
          {txHash && <ExternalLinks links={getExternalTxLinks(currentChainId, txHash)} />}
        </div>

        {!txHash && <ErrorState message={t('transactions.detail.invalidHash')} />}

        {txHash && loading && <LoadingState message={t('transactions.detail.loading')} />}

        {txHash && error && isTxNotFound(error) && (
          <TxNotFoundCard
            txHash={txHash}
            chainId={currentChainId}
            onChainChange={handleChainChange}
            onRetry={() => void refetch()}
          />
        )}

        {txHash && error && !isTxNotFound(error) && (
          <ErrorState
            message={errorMessage(error, t('transactions.detail.fetchFailed'))}
            onRetry={() => void refetch()}
          />
        )}

        {txHash && !loading && !error && txInfo && (
          <div className={stackStyle}>
            <Card>
              <CardHeader>
                <CardTitle>{t('transactions.detail.title')}</CardTitle>
              </CardHeader>
              <CardContent>
                <InfoGrid>
                  <InfoItem label={t('transactions.field.hash')}>{txInfo.hash}</InfoItem>
                  <InfoItem label={t('txCards.label.status')}>
                    <TxStatusBadge status={txInfo.status} hasBlock={txInfo.blockNumber !== null} />
                  </InfoItem>
                  <InfoItem label={t('blocks.field.blockNumber')}>
                    {txInfo.blockNumber === null ? (
                      t('ui.txStatus.pending')
                    ) : (
                      <TypedLink
                        to={`/chain/${currentChainId}/block/${txInfo.blockNumber}`}
                        className={linkStyle}
                      >
                        {formatNumber(BigInt(txInfo.blockNumber))}
                      </TypedLink>
                    )}
                  </InfoItem>
                  {txInfo.blockNumber !== null && (
                    <InfoItem label={t('transactions.field.confirmations')}>
                      <span className={confirmationsRowStyle}>
                        <ConfirmationCount
                          headNumber={headBlockNumber}
                          blockNumber={txInfo.blockNumber}
                        />
                        {finalityLabel && (
                          <Badge
                            variant={finalityLabel === 'finalized' ? 'default' : 'info'}
                            size="sm"
                          >
                            {finalityLabel === 'finalized'
                              ? t('blocks.badge.finalized')
                              : t('blocks.badge.safe')}
                          </Badge>
                        )}
                      </span>
                    </InfoItem>
                  )}
                  <InfoItem label={t('transactions.field.transactionIndex')}>
                    {txInfo.transactionIndex ?? t('ui.txStatus.pending')}
                  </InfoItem>
                  <InfoItem label={t('blocks.internalTxns.col.from')}>
                    <CopyableHash
                      value={txInfo.fromAddress}
                      href={`/chain/${currentChainId}/address/${txInfo.fromAddress}`}
                    />
                  </InfoItem>
                  <InfoItem label={t('blocks.internalTxns.col.to')}>
                    {txInfo.toAddress ? (
                      <CopyableHash
                        value={txInfo.toAddress}
                        href={`/chain/${currentChainId}/address/${txInfo.toAddress}`}
                      />
                    ) : (
                      t('transactions.detail.value.contractCreation')
                    )}
                  </InfoItem>
                  <InfoItem label={t('blocks.internalTxns.col.value')}>
                    <span title={`${txInfo.value} wei`}>
                      {formatValueByUnit(BigInt(txInfo.value), valueChain, valueUnit).text}
                    </span>{' '}
                    {valueUnit !== 'native' && (
                      <span className={approxHintStyle}>
                        {`≈ ${formatValueByUnit(BigInt(txInfo.value), valueChain, 'native').text}`}
                      </span>
                    )}{' '}
                    {nativePrice != null && (
                      <UsdValue
                        usd={nativeAmountToUsd(BigInt(txInfo.value), nativePrice)}
                        price={nativePrice}
                      />
                    )}
                  </InfoItem>
                  <InfoItem label={t('transactions.field.valueUnit')}>
                    <UnitToggle symbol={valueChain.symbol} />
                  </InfoItem>
                  <InfoItem label={t('blocks.field.gasLimit')}>{formatGasString(txInfo.gasLimit)}</InfoItem>
                  {txInfo.gasUsed && (
                    <InfoItem label={t('blocks.field.gasUsed')}>{formatGasString(txInfo.gasUsed)}</InfoItem>
                  )}
                  {txFeeWei !== null && (
                    <InfoItem label={t('transactions.field.transactionFee')}>
                      <span title={`${txFeeWei} wei`}>
                        {formatValueByUnit(txFeeWei, valueChain, valueUnit).text}
                      </span>
                    </InfoItem>
                  )}
                  {txInfo.gasPrice && (
                    <InfoItem label={t('transactions.field.gasPrice')}>{formatGasPrice(txInfo.gasPrice)} gwei</InfoItem>
                  )}
                  {txInfo.maxFeePerGas && (
                    <InfoItem label={t('transactions.field.maxFeePerGas')}>
                      {formatGasPrice(txInfo.maxFeePerGas)} gwei
                    </InfoItem>
                  )}
                  {txInfo.maxPriorityFeePerGas && (
                    <InfoItem label={t('transactions.field.maxPriorityFeePerGas')}>
                      {formatGasPrice(txInfo.maxPriorityFeePerGas)} gwei
                    </InfoItem>
                  )}
                  {txInfo.maxFeePerBlobGas && (
                    <InfoItem label={t('transactions.field.maxFeePerBlobGas')}>
                      {formatGasPrice(txInfo.maxFeePerBlobGas)} gwei
                    </InfoItem>
                  )}
                  {txInfo.type === 3 && (
                    <>
                      <InfoItem label={t('transactions.field.blobVersionedHashes')}>
                        {txInfo.blobVersionedHashes !== undefined &&
                          txInfo.blobVersionedHashes.length > 0 ? (
                              <span className={blobHashListStyle}>
                                <span>
                                  {tPlural(
                                    'transactions.detail.blobCount',
                                    txInfo.blobVersionedHashes.length,
                                  )}
                                </span>
                                {txInfo.blobVersionedHashes.map(hash => (
                                  <span key={hash}>{hash}</span>
                                ))}
                              </span>
                            ) : (
                              t('transactions.detail.blobsNotReturned')
                            )}
                      </InfoItem>
                      <InfoItem label={t('transactions.field.blobPayloads')}>
                        <span className={blobHashListStyle}>
                          <a
                            className={linkStyle}
                            href={`https://blobscan.com/tx/${txHash}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {t('transactions.detail.blobscanLink')}
                            <span className={topicLinkArrowStyle}>↗</span>
                          </a>
                          <span className={blobSidecarNoteStyle}>
                            {t('transactions.detail.blobscanNote')}
                          </span>
                        </span>
                      </InfoItem>
                    </>
                  )}
                  {txInfo.effectiveGasPrice && (
                    <InfoItem label={t('transactions.field.effectiveGasPrice')}>
                      {formatGasPrice(txInfo.effectiveGasPrice)} gwei
                    </InfoItem>
                  )}
                  <InfoItem label={t('txCards.label.nonce')}>{txInfo.nonce}</InfoItem>
                  <InfoItem label={t('transactions.field.transactionType')}>
                    {getTxTypeText(txInfo.type)}
                  </InfoItem>
                  {txInfo.timestamp && (
                    <InfoItem label={t('blocks.field.timestamp')}>
                      {formatDateTime(txInfo.timestamp)}
                    </InfoItem>
                  )}
                  {txInfo.contractAddress && (
                    <InfoItem label={t('transactions.field.createdContract')}>
                      <TypedLink
                        to={`/chain/${currentChainId}/contract/${txInfo.contractAddress}`}
                        className={linkStyle}
                      >
                        {txInfo.contractAddress}
                      </TypedLink>
                    </InfoItem>
                  )}
                </InfoGrid>
              </CardContent>
            </Card>

            {txInfo.authorizationList && txInfo.authorizationList.length > 0 && (
              <AuthorizationsCard
                chainId={currentChainId}
                authorizations={txInfo.authorizationList}
              />
            )}

            <FunctionCallCard
              chainId={currentChainId}
              inputData={txInfo.inputData}
              toAddress={txInfo.toAddress}
              abi={contractAbi}
              resolvedFunction={
                functionSelector !== null ? signatureOutcomes[functionSelector] : undefined
              }
            />

            <SafeMultisigCard
              chainId={currentChainId}
              decoded={safeExec}
              resolvedInner={
                safeInnerSelector !== null ? signatureOutcomes[safeInnerSelector] : undefined
              }
            />

            {entryPointVersion !== null && userOpEvents.length > 0 && (
              <AccountAbstractionCard
                chainId={currentChainId}
                version={entryPointVersion}
                events={userOpEvents}
                decodedOps={decodedUserOps}
                results={userOpResults}
              />
            )}

            {txInfo.status === 0 && (
              <RevertReasonCard
                chainId={currentChainId}
                txHash={txInfo.hash}
                toAddress={txInfo.toAddress}
                fromAddress={txInfo.fromAddress}
                inputData={txInfo.inputData}
                blockNumber={txInfo.blockNumber}
                gasLimit={txInfo.gasLimit}
                abi={contractAbi}
              />
            )}

            {txInfo.tokenTransfers && txInfo.tokenTransfers.length > 0 && (
              <TokenTransfersCard chainId={currentChainId} transfers={txInfo.tokenTransfers} />
            )}

            {txInfo.logs.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle>{t('transactions.detail.logsTitle')}</CardTitle>
                </CardHeader>
                <CardContent>
                  {txInfo.logs.map((log, index) => (
                    <EventLogEntry
                      key={`${log.address}-${log.logIndex ?? index}`}
                      log={log}
                      index={index}
                      chainId={currentChainId}
                      toAddress={txInfo.toAddress}
                      abi={contractAbi}
                      resolvedEvent={
                        log.topics.length > 0
                          ? signatureOutcomes[log.topics[0].toLowerCase()]
                          : undefined
                      }
                    />
                  ))}
                </CardContent>
              </Card>
            )}

            {txInfo.status !== -1 && (
              <>
                <CallTraceCard
                  chainId={currentChainId}
                  txHash={txInfo.hash}
                  txGasUsed={txInfo.gasUsed ?? null}
                />
                <OpcodeTraceCard
                  chainId={currentChainId}
                  txHash={txInfo.hash}
                  blockNumber={txBlockNumber === null ? null : Number(txBlockNumber)}
                />
                <BalanceChangesCard
                  chainId={currentChainId}
                  txHash={txInfo.hash}
                  transfers={txInfo.tokenTransfers ?? []}
                />
                <StateDiffCard chainId={currentChainId} txHash={txInfo.hash} />
              </>
            )}

            <RawJsonCard
              identity={`${currentChainId}:${txInfo.hash}`}
              title={t('blocks.detail.rawJsonTitle')}
              fetchers={rawJsonFetchers}
            />
          </div>
        )}
      </PageContainer>
    </>
  );
}
