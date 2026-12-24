import { css } from '@linaria/core';

import { monoStyle } from '@/components/ui/DataTable';
import { protocolRouterLabel } from '@/config/knownRouters';
import { t, useLocale } from '@/i18n';
import type { SignatureOutcome } from '@/services/signatures';
import type { RpcTransaction } from '@/util/blockRpcData';
import { selectorOf } from '@/util/txDecode';

const hasNoInputData = (inputData: string | undefined): boolean =>
  inputData === undefined || inputData === '' || inputData === '0x';

type MethodDisplay =
  | { kind: 'transfer' }
  | { kind: 'creation' }
  | { kind: 'unparsed' }
  | { kind: 'selector'; selector: string }
  | { kind: 'resolved'; name: string; signature: string; moreCount: number };

export function methodDisplay(
  inputData: string | undefined,
  toAddress: string | null | undefined,
  outcome: SignatureOutcome | undefined,
): MethodDisplay {
  if (toAddress == null || toAddress === '') return { kind: 'creation' };
  if (hasNoInputData(inputData)) return { kind: 'transfer' };
  const selector = selectorOf(inputData);
  if (selector === null) return { kind: 'unparsed' };
  if (outcome === undefined || !('signatures' in outcome) || outcome.signatures.length === 0) {
    return { kind: 'selector', selector };
  }
  const [first, ...rest] = outcome.signatures;
  const parenIndex = first.indexOf('(');
  return {
    kind: 'resolved',
    name: parenIndex > 0 ? first.slice(0, parenIndex) : first,
    signature: first,
    moreCount: rest.length,
  };
}

export function pageMethodSelectors(
  transactions: readonly Pick<RpcTransaction, 'inputData' | 'toAddress'>[],
): string[] {
  const selectors = new Set<string>();
  for (const tx of transactions) {
    if (tx.toAddress == null || tx.toAddress === '') continue;
    const selector = selectorOf(tx.inputData);
    if (selector !== null) selectors.add(selector);
  }
  return [...selectors];
}

const noMethodStyle = css`
  color: var(--haze-color-text-muted);
`;

const moreCandidatesStyle = css`
  color: var(--haze-color-text-muted);
  margin-left: var(--haze-space-1);
`;

const openchainChipStyle = css`
  display: inline-block;
  margin-left: var(--haze-space-1);
  padding: 0 var(--haze-space-1);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm);
  font-size: 10px;
  line-height: 16px;
  color: var(--haze-color-text-muted);
  vertical-align: middle;
  white-space: nowrap;
`;

const protocolChipStyle = css`
  display: inline-block;
  margin-right: var(--haze-space-1);
  padding: 0 var(--haze-space-1);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm);
  background: var(--haze-color-primary-subtle);
  font-size: 10px;
  line-height: 16px;
  color: var(--haze-color-text);
  vertical-align: middle;
  white-space: nowrap;
`;

export const methodColumnStyle = css`
  @media (max-width: 768px) {
    display: none;
  }
`;

const truncateSelector = (selector: string): string => `${selector.slice(0, 8)}…`;

export const truncatedAddress = (address: string): string =>
  `${address.slice(0, 8)}…${address.slice(-6)}`;

export function ProtocolRouterChip({
  chainId,
  toAddress,
}: {
  chainId: number;
  toAddress: string | null | undefined;
}) {
  const router = protocolRouterLabel(chainId, toAddress);
  if (router === null) return null;
  return <span className={protocolChipStyle}>{router.label}</span>;
}

export function MethodCell({
  inputData,
  toAddress,
  outcome,
  routerLabel,
}: {
  inputData: string | undefined;
  toAddress: string | null | undefined;
  outcome: SignatureOutcome | undefined;
  routerLabel?: string | null;
}) {
  useLocale();
  const display = methodDisplay(inputData, toAddress, outcome);
  const chip =
    routerLabel != null && (display.kind === 'selector' || display.kind === 'resolved') ? (
      <span className={protocolChipStyle}>{routerLabel}</span>
    ) : null;
  switch (display.kind) {
    case 'transfer':
      return (
        <span className={noMethodStyle} title={t('transactions.method.noInputData')}>
          —
        </span>
      );
    case 'unparsed':
      return (
        <span className={noMethodStyle} title={t('transactions.method.noSelector')}>
          —
        </span>
      );
    case 'creation':
      return (
        <span title={t('transactions.method.creationTitle')}>
          {t('transactions.method.creation')}
        </span>
      );
    case 'selector':
      return (
        <>
          {chip}
          <span className={monoStyle} title={display.selector}>
            {truncateSelector(display.selector)}
          </span>
        </>
      );
    case 'resolved':
      return (
        <>
          {chip}
          <span title={display.signature}>
            <span className={monoStyle}>{display.name}</span>
            {display.moreCount > 0 && (
              <span className={moreCandidatesStyle}>
                {t('txCards.sig.moreCandidates', { count: display.moreCount })}
              </span>
            )}
            <span className={openchainChipStyle}>openchain</span>
          </span>
        </>
      );
  }
}

export function TxMethodCell({
  tx,
  outcomes,
  chainId,
}: {
  tx: Pick<RpcTransaction, 'inputData' | 'toAddress'>;
  outcomes: Record<string, SignatureOutcome>;
  chainId: number;
}) {
  const selector = selectorOf(tx.inputData);
  const router = protocolRouterLabel(chainId, tx.toAddress);
  return (
    <MethodCell
      inputData={tx.inputData}
      toAddress={tx.toAddress}
      outcome={selector !== null ? outcomes[selector] : undefined}
      routerLabel={router?.label ?? null}
    />
  );
}
