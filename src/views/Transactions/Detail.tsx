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
import { getChainInfo, getChainName, getChainSymbol } from '@/config/chains';
import { parseChainIdParam } from '@/util/chainParam';
import { errorMessage } from '@/util/errorHandler';
import { getExternalTxLinks } from '@/config/externalTools';
import { chainRedirect } from '@/views/chainNav';
import { UnsupportedChainState } from '@/views/Home/UnsupportedChainState';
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
  const types: Record<number, string> = {
    0: 'Legacy',
    1: 'EIP-2930',
    2: 'EIP-1559',
    3: 'EIP-4844 (Blob)',
    4: 'EIP-7702',
  };
  return types[type] ?? `Type ${type}`;
};

// Wrong-chain lookups: viem raises TransactionNotFoundError, and some
// providers answer with an RPC error whose message embeds "not found".
const isTxNotFound = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) return false;
  const name = 'name' in error ? String(error.name) : '';
  const message = 'message' in error ? String(error.message) : '';
  return name === 'TransactionNotFoundError' || /not found|could not be found/i.test(message);
};

export default function TransactionDetail() {
  const { params, router } = useMatched();

  const currentChainId = parseChainIdParam(params.chainId) ?? 0;
  const chainInfo = getChainInfo(currentChainId);
  const txHash = params.txHash ?? '';

  // The service fetch guards an empty hash itself (no network), so the hook
  // runs unconditionally and the view reports the bad param.
  const { data: txInfo, loading, error, refetch } = useTransactionByHash(currentChainId, txHash);

  // ABI of the called contract, when the backend has a verified source for
  // it. Unverified contracts answer 404 (error set) or no data — both mean
  // "raw only" and are deliberately NOT treated as page failures. The
  // service guards an empty address itself, so the call is unconditional.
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

  // Function-call selector of this transaction's calldata, when present
  // (plain transfers and contract creations have none).
  const functionSelector = useMemo(() => selectorOf(txInfo?.inputData), [txInfo]);

  // Safe-style multisig decode: a successful execTransaction decode makes
  // the SafeMultisigCard render the inner call. Gated on a known target —
  // a contract creation cannot be a Safe exec. Pure decoder, total: any
  // non-match (including a truncated or malformed payload) is null.
  const safeExec = useMemo(
    () => (txInfo?.toAddress ? decodeSafeExecTransaction(txInfo.inputData) : null),
    [txInfo],
  );

  // Selector of the inner call payload (null for the plain-transfer case),
  // fed into the same batched openchain lookup as every other selector.
  const safeInnerSelector = useMemo(
    () => (safeExec !== null ? selectorOf(safeExec.data) : null),
    [safeExec],
  );

  // ERC-4337 bundle detection. Two independent signals must agree: the
  // called contract is a known canonical EntryPoint (address-based —
  // cheap and false-positive-free), and the receipt carries at least one
  // UserOperationEvent. Both decoders are total, so malformed calldata or
  // logs degrade to null/fewer rows, never a page error.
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
  // Receipt outcomes joined to the decoded ops by sender+nonce: one
  // entry per op, undefined where no event matched.
  const userOpResults = useMemo(
    () => (decodedUserOps !== null ? matchUserOpResults(txInfo?.logs ?? [], decodedUserOps) : []),
    [decodedUserOps, txInfo],
  );

  // Selectors worth an openchain lookup: the function selector when the
  // ABI is missing or does not match it, plus every log topic0 with no
  // decoded event name — resolved by the backend cache in ONE batched
  // request. One selector can repeat across a receipt's logs, so dedupe
  // before the API's 25-selector cap; beyond the cap the extras simply
  // stay raw. While the batch is in flight (or honestly unavailable) the
  // page renders exactly as before — resolved names only refine the raw
  // fallbacks in place, never block them.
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
    // Inner call of a decoded Safe execTransaction: the openchain name is
    // selector-based and contract-agnostic (chipped provenance), so it is
    // honest here even though the verified ABI belongs to the Safe.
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

  // Confirmations/finality inputs on the same polled channels the Blocks
  // views use: the finality heads behind the Safe/Finalized badge and the
  // home-feed head behind the confirmation count. Both hooks take the 0
  // guard for the unsupported-chain early return below (no RPC touched);
  // when either source fails they stay undefined and the row degrades to
  // what is actually known instead of inventing numbers.
  const headChainId = chainInfo ? currentChainId : 0;
  const finalityHeads = useFinalityHeads(headChainId).data;
  const { data: headFeed } = useLatestBlocksFeed(headChainId);

  // USD valuation of the Value row (browser-side DefiLlama layer). Runs
  // unconditionally like the hooks above: an unmapped chain settles null
  // without any network, and an unavailable price renders nothing — the
  // native amount row is complete on its own.
  const nativePrice = useNativeUsdPrice(currentChainId);

  // Value-unit preference (native / gwei / wei) for the Value and
  // Transaction Fee rows: subscribed storage so the UnitToggle re-renders
  // both rows in place, without a reload. The 'native' default renders
  // exactly the pre-toggle figures.
  const valueUnit = useSyncExternalStore(subscribeValueUnit, getValueUnit);

  // Mined-position facts. A pending tx has no block, so neither the
  // confirmation count nor a finality label exists yet.
  const txBlockNumber = txInfo?.blockNumber ?? null;
  const finalityLabel =
    txBlockNumber === null ? undefined : finalityLabelFor(finalityHeads, Number(txBlockNumber));
  const headBlockNumber = headFeed?.latestBlockNumber;

  // Raw JSON appendix sources: the verbatim eth_getTransactionByHash /
  // eth_getTransactionReceipt payloads, browser-fetched via the shared RPC
  // client (ephemeral node data — data-separation rule). A pending tx
  // still has a Transaction object, but no receipt exists yet: that
  // section states the absence honestly instead of fetching or erroring.
  // When the pending poll flips the tx to mined, the note clears and the
  // section (keyed by note) remounts into a real fetch.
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
      { label: 'Transaction', load: requestRaw('eth_getTransactionByHash') },
      {
        label: 'Receipt',
        load: requestRaw('eth_getTransactionReceipt'),
        note:
          txBlockNumber === null ? 'No receipt yet — the transaction is still pending' : undefined,
      },
    ];
  }, [currentChainId, txHash, txBlockNumber]);

  // Same-params refresh via the shared replace helper: the hash is
  // chain-agnostic, so switching chains re-resolves this exact
  // transaction on the target chain's RPC instead of kicking the user
  // back to the chain home page, without pushing a history entry.
  const handleChainChange = (newChainId: number) =>
    chainRedirect(router, newChainId, `/tx/${txHash}`, { replace: true });

  if (!chainInfo) {
    return (
      <>
        <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
        <PageContainer>
          {/* Unsupported-chain deep link: recovery CTAs instead of a bare
              error (Home/Blocks pattern). The tx-not-found branch below is
              a different, legit case and keeps its own copy. */}
          <UnsupportedChainState chainId={currentChainId} />
        </PageContainer>
      </>
    );
  }

  // Descriptor the Value / Transaction Fee rows format against: the same
  // symbol source every native figure on the page uses, plus the chain's
  // own decimals. The fallback covers hand-built chain descriptors (test
  // fixtures, partial custom-chain shims) that arrive without a usable
  // nativeCurrency figure — 18 is the EVM norm.
  const nativeDecimals = chainInfo.nativeCurrency?.decimals;
  const valueChain = { decimals: nativeDecimals ?? 18, symbol: getChainSymbol(currentChainId) };

  // Total fee actually paid: gasUsed × effectiveGasPrice (EIP-1559
  // receipts) or gasUsed × gasPrice (legacy). Absent until the receipt
  // lands — a pending tx renders no row, the same honesty as Gas Used.
  const feeRate = txInfo?.effectiveGasPrice ?? txInfo?.gasPrice;
  const txFeeWei = txInfo?.gasUsed && feeRate ? BigInt(txInfo.gasUsed) * BigInt(feeRate) : null;

  return (
    <>
      <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
      <PageContainer>
        {/* Cross-verification in an external explorer from the page head —
            available before/without the tx resolving. */}
        <div className={headerLinksRow}>
          <PageHeader
            title="Transaction Details"
            chainInfo={`${getChainName(currentChainId)} • Chain ID: ${currentChainId}`}
          />
          {txHash && <ExternalLinks links={getExternalTxLinks(currentChainId, txHash)} />}
        </div>

        {!txHash && <ErrorState message="Invalid transaction hash or chain ID" />}

        {txHash && loading && <LoadingState message="Loading transaction information..." />}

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
            message={errorMessage(error, 'Failed to fetch transaction information')}
            onRetry={() => void refetch()}
          />
        )}

        {txHash && !loading && !error && txInfo && (
          <div className={stackStyle}>
            <Card>
              <CardHeader>
                <CardTitle>Transaction Details</CardTitle>
              </CardHeader>
              <CardContent>
                <InfoGrid>
                  <InfoItem label="Transaction Hash">{txInfo.hash}</InfoItem>
                  <InfoItem label="Status">
                    <TxStatusBadge status={txInfo.status} hasBlock={txInfo.blockNumber !== null} />
                  </InfoItem>
                  <InfoItem label="Block Number">
                    {/* Pending tx (not yet mined): honest Pending text,
                        never a "0" or a /block/0 link. Mined txs link their
                        block — the standard explorer cross-link, and the
                        replacement for the removed page-level Back row. */}
                    {txInfo.blockNumber === null ? (
                      'Pending'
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
                    <InfoItem label="Confirmations">
                      <span className={confirmationsRowStyle}>
                        <ConfirmationCount
                          headNumber={headBlockNumber}
                          blockNumber={txInfo.blockNumber}
                        />
                        {finalityLabel && (
                          // Same badge semantics as the Blocks views:
                          // Finalized outranks Safe; a chain whose node
                          // reports neither tag shows the count only.
                          <Badge
                            variant={finalityLabel === 'finalized' ? 'default' : 'info'}
                            size="sm"
                          >
                            {finalityLabel === 'finalized' ? 'Finalized' : 'Safe'}
                          </Badge>
                        )}
                      </span>
                    </InfoItem>
                  )}
                  <InfoItem label="Transaction Index">
                    {txInfo.transactionIndex ?? 'Pending'}
                  </InfoItem>
                  <InfoItem label="From">
                    <CopyableHash
                      value={txInfo.fromAddress}
                      href={`/chain/${currentChainId}/address/${txInfo.fromAddress}`}
                    />
                  </InfoItem>
                  <InfoItem label="To">
                    {txInfo.toAddress ? (
                      <CopyableHash
                        value={txInfo.toAddress}
                        href={`/chain/${currentChainId}/address/${txInfo.toAddress}`}
                      />
                    ) : (
                      'Contract Creation'
                    )}
                  </InfoItem>
                  <InfoItem label="Value">
                    {/* Exact wei rides the title so the 4-decimal floor
                        never looks like lost precision. */}
                    <span title={`${txInfo.value} wei`}>
                      {formatValueByUnit(BigInt(txInfo.value), valueChain, valueUnit).text}
                    </span>{' '}
                    {/* Non-native units keep the human-readable native
                        figure one muted glance away. */}
                    {valueUnit !== 'native' && (
                      <span className={approxHintStyle}>
                        {`≈ ${formatValueByUnit(BigInt(txInfo.value), valueChain, 'native').text}`}
                      </span>
                    )}{' '}
                    {/* USD refinement: exact multiply on the wei amount,
                        cent rounding only at format time; nothing while
                        the price settles or when it is unavailable. */}
                    {nativePrice != null && (
                      <UsdValue
                        usd={nativeAmountToUsd(BigInt(txInfo.value), nativePrice)}
                        price={nativePrice}
                      />
                    )}
                  </InfoItem>
                  <InfoItem label="Value Unit">
                    <UnitToggle symbol={valueChain.symbol} />
                  </InfoItem>
                  <InfoItem label="Gas Limit">{formatGasString(txInfo.gasLimit)}</InfoItem>
                  {txInfo.gasUsed && (
                    <InfoItem label="Gas Used">{formatGasString(txInfo.gasUsed)}</InfoItem>
                  )}
                  {txFeeWei !== null && (
                    <InfoItem label="Transaction Fee">
                      {/* Exact wei rides the title: the gwei readout
                          truncates the sub-gwei remainder, the native
                          figure the 4th decimal. */}
                      <span title={`${txFeeWei} wei`}>
                        {formatValueByUnit(txFeeWei, valueChain, valueUnit).text}
                      </span>
                    </InfoItem>
                  )}
                  {txInfo.gasPrice && (
                    <InfoItem label="Gas Price">{formatGasPrice(txInfo.gasPrice)} gwei</InfoItem>
                  )}
                  {txInfo.maxFeePerGas && (
                    <InfoItem label="Max Fee Per Gas">
                      {formatGasPrice(txInfo.maxFeePerGas)} gwei
                    </InfoItem>
                  )}
                  {txInfo.maxPriorityFeePerGas && (
                    <InfoItem label="Max Priority Fee Per Gas">
                      {formatGasPrice(txInfo.maxPriorityFeePerGas)} gwei
                    </InfoItem>
                  )}
                  {txInfo.maxFeePerBlobGas && (
                    <InfoItem label="Max Fee Per Blob Gas">
                      {formatGasPrice(txInfo.maxFeePerBlobGas)} gwei
                    </InfoItem>
                  )}
                  {/* EIP-4844 sidecar visibility, type 3 only: the
                      versioned-hash list when the RPC surfaced it, plus
                      the one external affordance for the payloads
                      themselves. Other tx types render neither row even
                      if a quirky RPC attached blob fields. */}
                  {txInfo.type === 3 && (
                    <>
                      <InfoItem label="Blob Versioned Hashes">
                        {txInfo.blobVersionedHashes !== undefined &&
                          txInfo.blobVersionedHashes.length > 0 ? (
                              <span className={blobHashListStyle}>
                                {/* Count first (the one-glance figure), one
                                hash per line below. */}
                                <span>
                                  {`${txInfo.blobVersionedHashes.length} ${
                                    txInfo.blobVersionedHashes.length === 1 ? 'blob' : 'blobs'
                                  }`}
                                </span>
                                {txInfo.blobVersionedHashes.map(hash => (
                                  <span key={hash}>{hash}</span>
                                ))}
                              </span>
                            ) : (
                              'Not returned by this RPC'
                            )}
                      </InfoItem>
                      <InfoItem label="Blob Payloads">
                        <span className={blobHashListStyle}>
                          <a
                            className={linkStyle}
                            href={`https://blobscan.com/tx/${txHash}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            View blobs on Blobscan
                            <span className={topicLinkArrowStyle}>↗</span>
                          </a>
                          <span className={blobSidecarNoteStyle}>
                            External site, not part of this explorer — blob payloads are not served
                            by this RPC.
                          </span>
                        </span>
                      </InfoItem>
                    </>
                  )}
                  {txInfo.effectiveGasPrice && (
                    <InfoItem label="Effective Gas Price">
                      {formatGasPrice(txInfo.effectiveGasPrice)} gwei
                    </InfoItem>
                  )}
                  <InfoItem label="Nonce">{txInfo.nonce}</InfoItem>
                  <InfoItem label="Transaction Type">{getTxTypeText(txInfo.type)}</InfoItem>
                  {txInfo.timestamp && (
                    <InfoItem label="Timestamp">
                      {formatDateTime(txInfo.timestamp)}
                    </InfoItem>
                  )}
                  {txInfo.contractAddress && (
                    <InfoItem label="Created Contract">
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

            {/* ERC-4337 bundle: both gates (canonical EntryPoint target +
                ≥1 UserOperationEvent) hold — every other tx renders the
                byte-identical page it had before. */}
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
                  <CardTitle>Event Logs</CardTitle>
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

            {/* Call trace: every MINED tx gets the card (the tracer itself
                decides whether anything was recorded); pending txs have
                nothing to trace yet. Collapsed by default; the trace is
                fetched from the browser only on first expand. */}
            {txInfo.status !== -1 && (
              <CallTraceCard
                chainId={currentChainId}
                txHash={txInfo.hash}
                txGasUsed={txInfo.gasUsed ?? null}
              />
            )}

            {/* Raw JSON appendix: verbatim RPC payloads behind this page,
                collapsed by default and fetched on first expand only. The
                identity is this transaction's — the route reuses this
                subtree across transactions, so without it the section
                latches would show the previous transaction's payload. */}
            <RawJsonCard
              identity={`${currentChainId}:${txInfo.hash}`}
              title="Raw JSON"
              fetchers={rawJsonFetchers}
            />
          </div>
        )}
      </PageContainer>
    </>
  );
}
