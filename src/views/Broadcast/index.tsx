import { useEffect, useState } from 'react';
import { css, cx } from '@linaria/core';
import { navigate } from '@native-router/core';
import { TypedLink, useMatched } from '@native-router/react';
import { getAddress } from 'viem';
import { sendRawTransaction } from 'viem/actions';
import { Alert } from 'haze-ui';

import TopNavigation from '@/components/TopNavigation';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { linkStyle, monoStyle } from '@/components/ui/DataTable';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { getChainInfo, getChainName } from '@/config/chains';
import { formatGasPrice, formatNumber } from '@/util/format';
import { useDebouncedValue } from '@/util/useDebouncedQueryParam';
import { errorMessage } from '@/util/errorHandler';
import { createRpcClient } from '@/util/realTimeData';
import {
  decodeRawTransaction,
  type DecodedRawTransaction,
  type RawTransactionDecodeResult,
} from '@/util/rawTxDecode';
import { formatPoolValue } from '@/views/Transactions/Pending';
import { UnsupportedChainPage } from '@/views/UnsupportedChainPage';
import { chainPageInfo, useChainPage } from '@/views/chainNav';
import { t, tPlural, useLocale } from '@/i18n';
import { richMessage } from '@/i18n/rich';

const TX_TYPE_LABELS: Record<DecodedRawTransaction['type'], string> = {
  legacy: 'Legacy',
  eip2930: 'EIP-2930',
  eip1559: 'EIP-1559',
  eip4844: 'EIP-4844',
  eip7702: 'EIP-7702',
};

export function classifyBroadcastRejection(message: string): string {
  if (/already known|already exists/i.test(message)) {
    return t('broadcast.reject.known', { message });
  }
  if (
    /nonce too low|nonce too high|incorrect nonce|invalid nonce|insufficient funds|underpriced|intrinsic gas too low|exceeds block gas limit|invalid chain id/i.test(
      message,
    )
  ) {
    return t('broadcast.reject.rejected', { message });
  }
  return message;
}

const rawInputArea = css`
  display: block;
  width: 100%;
  min-height: 120px;
  resize: vertical;
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  line-height: var(--haze-leading-relaxed);
  padding: var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  background: var(--haze-color-bg);
  color: var(--haze-color-text);

  &:focus-visible {
    outline: 2px solid var(--haze-color-primary);
    outline-offset: -1px;
  }
`;

const actionRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  margin-top: var(--haze-space-3);
  flex-wrap: wrap;
`;

const noticeBox = css`
  margin-top: var(--haze-space-4);
`;

const failureLead = css`
  margin: 0 0 var(--haze-space-1) 0;
`;

const rpcMessageStyle = css`
  display: block;
  margin-top: var(--haze-space-2);
  padding: var(--haze-space-2) var(--haze-space-3);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  background: var(--haze-color-bg-subtle);
  word-break: break-all;
`;

const previewCard = css`
  margin-top: var(--haze-space-5);
`;

const warningsStack = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-3);
  margin-bottom: var(--haze-space-4);
`;

type BroadcastState =
  { status: 'idle' } | { status: 'pending' } | { status: 'failed'; message: string };

export default function BroadcastTransactionPage() {
  useLocale();
  const { rawChainId, currentChainId, chainInfo, handleChainChange } = useChainPage('/broadcast');

  if (!chainInfo) {
    return (
      <UnsupportedChainPage
        chainId={currentChainId}
        onChainChange={handleChainChange}
        rawChainId={rawChainId}
      />
    );
  }

  return (
    <>
      <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
      <PageContainer>
        <PageHeader
          title={t('broadcast.title')}
          chainInfo={chainPageInfo(currentChainId)}
        />

        <BroadcastBody chainId={currentChainId} />
      </PageContainer>
    </>
  );
}

function BroadcastBody({ chainId }: { chainId: number }) {
  useLocale();
  const { router } = useMatched();
  const [rawInput, setRawInput] = useState('');
  const [decode, setDecode] = useState<RawTransactionDecodeResult | null>(null);
  const [broadcast, setBroadcast] = useState<BroadcastState>({ status: 'idle' });

  const debouncedRaw = useDebouncedValue(rawInput, 300);

  useEffect(() => {
    const trimmed = debouncedRaw.trim();
    if (trimmed === '') {
      setDecode(null);
      return;
    }
    let cancelled = false;
    decodeRawTransaction(trimmed)
      .then(result => {
        if (!cancelled) setDecode(result);
      })
      .catch(() => {
        if (!cancelled) {
          setDecode({ ok: false, error: t('broadcast.decoderFailed') });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedRaw]);

  const currentTrimmedRaw = rawInput.trim();

  const settled = currentTrimmedRaw === debouncedRaw.trim();
  const tx = settled && decode?.ok ? decode.tx : null;

  const mismatchInfo =
    tx !== null && tx.chainId !== null && tx.chainId !== chainId
      ? { txChainId: tx.chainId, txChainName: getChainName(tx.chainId) }
      : null;
  const currentChainName = getChainName(chainId);

  const valueChain = getChainInfo(tx?.chainId ?? chainId);
  const valueDecimals = valueChain?.nativeCurrency.decimals ?? 18;
  const valueSymbol = valueChain?.nativeCurrency.symbol ?? 'ETH';

  const busy = broadcast.status === 'pending';
  const unsettled = !settled;
  const broadcastDisabled = tx === null || mismatchInfo !== null || busy;
  const disabledTitle = busy
    ? t('broadcast.disabled.busy')
    : unsettled
      ? t('broadcast.disabled.rechecking')
      : tx === null
        ? currentTrimmedRaw === ''
          ? t('broadcast.disabled.empty')
          : t('broadcast.disabled.invalid')
        : mismatchInfo !== null
          ? t('broadcast.disabled.mismatch', {
              txChain: mismatchInfo.txChainName,
              txChainId: mismatchInfo.txChainId,
              chain: currentChainName,
              chainId,
            })
          : undefined;

  const broadcastTx = async () => {
    if (tx === null || mismatchInfo !== null || busy) return;
    setBroadcast({ status: 'pending' });
    try {
      const client = await createRpcClient(chainId);
      const hash = await sendRawTransaction(client, {
        serializedTransaction: currentTrimmedRaw as `0x${string}`,
      });
      void navigate(router, `/chain/${chainId}/tx/${hash}`).catch(() => undefined);
    } catch (err) {
      setBroadcast({
        status: 'failed',
        message: errorMessage(err),
      });
    }
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{t('broadcast.raw.title')}</CardTitle>
          <CardDescription>
            {t('broadcast.raw.description', { chain: currentChainName })}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <textarea
            className={rawInputArea}
            aria-label={t('broadcast.raw.aria')}
            placeholder="0x…"
            value={rawInput}
            onChange={event => setRawInput(event.target.value)}
            spellCheck={false}
          />
          <div className={actionRow}>
            <Button
              onClick={() => {
                void broadcastTx();
              }}
              disabled={broadcastDisabled}
              title={disabledTitle}
            >
              {busy ? t('broadcast.button.broadcasting') : t('broadcast.button.broadcast')}
            </Button>
            {broadcast.status === 'failed' && (
              <Button variant="secondary" onClick={() => setBroadcast({ status: 'idle' })}>
                {t('broadcast.button.clearFailure')}
              </Button>
            )}
          </div>

          {decode !== null && !decode.ok && (
            <div className={noticeBox}>
              <Alert variant="danger">
                {t('broadcast.decodeError', { error: decode.error })}
              </Alert>
            </div>
          )}

          {broadcast.status === 'failed' && (
            <div className={noticeBox}>
              <Alert variant="danger">
                <p className={failureLead}>{t('broadcast.failure.lead')}</p>
                <code className={cx(monoStyle, rpcMessageStyle)}>
                  {classifyBroadcastRejection(broadcast.message)}
                </code>
              </Alert>
            </div>
          )}
        </CardContent>
      </Card>

      {tx !== null && (
        <Card className={previewCard}>
          <CardHeader>
            <CardTitle>{t('broadcast.preview.title')}</CardTitle>
            <CardDescription>{t('broadcast.preview.description')}</CardDescription>
          </CardHeader>
          <CardContent>
            {(mismatchInfo !== null || tx.chainId === null || tx.from === null) && (
              <div className={warningsStack}>
                {mismatchInfo !== null && (
                  <Alert variant="danger">
                    {richMessage('broadcast.warning.wrongNetwork', {
                      strong: <strong>{t('broadcast.warning.wrongNetworkLead')}</strong>,
                      txChain: mismatchInfo.txChainName,
                      txChainId: mismatchInfo.txChainId,
                      chain: currentChainName,
                      chainId,
                    })}
                  </Alert>
                )}
                {tx.chainId === null && (
                  <Alert variant="warning">
                    {richMessage('broadcast.warning.legacy', {
                      strong: <strong>{t('broadcast.warning.legacyLead')}</strong>,
                    })}
                  </Alert>
                )}
                {tx.from === null && (
                  <Alert variant="warning">
                    {richMessage('broadcast.warning.sender', {
                      strong: <strong>{t('broadcast.warning.senderLead')}</strong>,
                    })}
                  </Alert>
                )}
              </div>
            )}

            <InfoGrid>
              <InfoItem label={t('broadcast.field.type')}>
                <Badge variant="info" size="sm">
                  {TX_TYPE_LABELS[tx.type]}
                </Badge>
              </InfoItem>
              <InfoItem label={t('broadcast.field.chainId')}>
                {tx.chainId === null ? (
                  <span title={t('broadcast.chainId.noneTitle')}>
                    {t('broadcast.chainId.none')}
                  </span>
                ) : (
                  formatNumber(BigInt(tx.chainId))
                )}
              </InfoItem>
              <InfoItem label={t('broadcast.field.from')}>
                {tx.from !== null ? (
                  <CopyableHash
                    value={getAddress(tx.from)}
                    href={`/chain/${chainId}/address/${getAddress(tx.from)}`}
                  />
                ) : (
                  <span title={t('broadcast.from.notRecoverableTitle')}>
                    {t('broadcast.from.notRecoverable')}
                  </span>
                )}
              </InfoItem>
              <InfoItem label={t('broadcast.field.to')}>
                {tx.to !== null ? (
                  <TypedLink
                    to={`/chain/${chainId}/address/${getAddress(tx.to)}`}
                    className={linkStyle}
                    title={getAddress(tx.to)}
                  >
                    {getAddress(tx.to)}
                  </TypedLink>
                ) : (
                  <span title={t('broadcast.to.contractCreationTitle')}>
                    {t('broadcast.to.contractCreation')}
                  </span>
                )}
              </InfoItem>
              <InfoItem label={t('broadcast.field.value')}>
                <span
                  title={
                    tx.chainId === null
                      ? t('broadcast.value.pre155Title', { symbol: valueSymbol })
                      : t('broadcast.value.weiTitle', { wei: String(tx.value) })
                  }
                >
                  {formatPoolValue(tx.value, valueDecimals, valueSymbol)}
                </span>
              </InfoItem>
              <InfoItem label={t('broadcast.field.nonce')}>{formatNumber(tx.nonce)}</InfoItem>
              <InfoItem label={t('broadcast.field.gasLimit')}>{formatNumber(tx.gas)}</InfoItem>
              {tx.gasPrice !== undefined && (
                <InfoItem label={t('broadcast.field.gasPrice')}>
                  {formatGasPrice(tx.gasPrice)} gwei
                </InfoItem>
              )}
              {tx.maxFeePerGas !== undefined && (
                <InfoItem label={t('broadcast.field.maxFeePerGas')}>
                  {formatGasPrice(tx.maxFeePerGas)} gwei
                </InfoItem>
              )}
              {tx.maxPriorityFeePerGas !== undefined && (
                <InfoItem label={t('broadcast.field.maxPriorityFeePerGas')}>
                  {formatGasPrice(tx.maxPriorityFeePerGas)} gwei
                </InfoItem>
              )}
              {tx.maxFeePerBlobGas !== undefined && (
                <InfoItem label={t('broadcast.field.maxFeePerBlobGas')}>
                  {formatGasPrice(tx.maxFeePerBlobGas)} gwei
                </InfoItem>
              )}
              {tx.accessListLength !== undefined && tx.accessListLength > 0 && (
                <InfoItem label={t('broadcast.field.accessList')}>
                  {tPlural('broadcast.accessList.count', tx.accessListLength, {
                    num: formatNumber(tx.accessListLength),
                  })}
                </InfoItem>
              )}
              {tx.blobVersionedHashes !== undefined && tx.blobVersionedHashes.length > 0 && (
                <InfoItem label={t('broadcast.field.blobVersionedHashes')}>
                  <span title={tx.blobVersionedHashes.join('\n')}>
                    {tPlural('broadcast.blobs.count', tx.blobVersionedHashes.length, {
                      num: tx.blobVersionedHashes.length,
                    })}
                  </span>
                </InfoItem>
              )}
              {tx.authorizationListLength !== undefined && tx.authorizationListLength > 0 && (
                <InfoItem label={t('broadcast.field.authorizations')}>
                  <span title={t('broadcast.authorizations.title')}>
                    {formatNumber(tx.authorizationListLength)}
                  </span>
                </InfoItem>
              )}
              <InfoItem label={t('broadcast.field.inputData')}>
                {tx.dataByteLength === 0 ? (
                  <span title={t('broadcast.input.emptyTitle')}>{t('broadcast.input.empty')}</span>
                ) : (
                  <span
                    className={monoStyle}
                    title={t('broadcast.input.bytesTitle', { bytes: tx.dataByteLength })}
                  >
                    {t('broadcast.input.bytes', {
                      count: formatNumber(BigInt(tx.dataByteLength)),
                      preview: tx.dataPreview,
                    })}
                  </span>
                )}
              </InfoItem>
            </InfoGrid>
          </CardContent>
        </Card>
      )}
    </>
  );
}
