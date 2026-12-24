import { useCallback, useMemo, useState } from 'react';
import type { Hex } from 'viem';

import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { ErrorState } from '@/components/ui/ErrorState';
import {
  LazyCollapsibleHeader,
  lazyHeaderMetaStyle,
  lazyHeaderTitleRowStyle,
} from '@/components/ui/LazyCollapsibleHeader';
import { getChainSymbol, getNativeDecimals } from '@/config/chains';
import { t, useLocale } from '@/i18n';
import { useStorageLayout } from '@/services/contracts';
import type { StorageLayout, StorageMember } from '@/types/storage';
import { HEX_ADDRESS_RE } from '@/util/address';
import { formatValuePrecise } from '@/util/format';
import {
  countStorageChanges,
  type AccountStateChange,
  type StateDiff,
  type StorageSlotChange,
} from '@/util/stateDiffFormat';
import {
  fetchStateDiff,
  isStateDiffUnsupportedError,
  STATE_DIFF_BUDGET_MS,
} from '@/util/stateDiffRpc';
import { formatInplaceWordValue, parseSlotNumber } from '@/util/storageSlots';
import { useLazyExpand } from '@/util/useLazyExpand';
import { TimeoutError } from '@/util/withTimeout';
import { truncatedAddress } from '@/views/Transactions/methodColumn';

import {
  replayCaveatStyle,
  stateDiffAccountStyle,
  stateDiffLabelStyle,
  stateDiffMutedStyle,
  stateDiffRowStyle,
  transferArrowStyle,
} from './styles';

const VISIBLE_SLOT_ROWS = 200;

const SOURCE_LABEL: Record<StateDiff['source'], string> = {
  prestate: 'debug_traceTransaction · prestateTracer',
  replay: 'trace_replayTransaction',
};

type DiffState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'loaded'; diff: StateDiff }
  | { phase: 'empty' }
  | { phase: 'unsupported' }
  | { phase: 'error'; timedOut: boolean };

type BalanceChange = NonNullable<AccountStateChange['balance']>;
type CodeChange = NonNullable<AccountStateChange['code']>;

const compactWord = (word: Hex): string => {
  const digits = word.slice(2).replace(/^0+/, '');
  const trimmed = digits === '' ? '0' : digits;
  return trimmed.length <= 16 ? `0x${trimmed}` : `0x${trimmed.slice(0, 6)}…${trimmed.slice(-4)}`;
};

const codeSizeLabel = (code: Hex): string =>
  t('txCards.stateDiff.bytesLabel', { count: (code.length - 2) / 2 });

const codeChangeLabel = (change: CodeChange): string => {
  if (change.from === null && change.to !== null) {
    return t('txCards.stateDiff.codeDeployed', { size: codeSizeLabel(change.to) });
  }
  if (change.to === null && change.from !== null) {
    return t('txCards.stateDiff.codeRemoved', { size: codeSizeLabel(change.from) });
  }
  if (change.from !== null && change.to !== null) {
    return t('txCards.stateDiff.codeResized', {
      from: codeSizeLabel(change.from),
      to: codeSizeLabel(change.to),
    });
  }
  return t('txCards.stateDiff.codeChanged');
};

const balanceDeltaLabel = (
  change: BalanceChange,
  symbol: string,
  nativeDecimals: number,
): string => {
  const delta = change.to - change.from;
  const magnitude = formatValuePrecise(delta < 0n ? -delta : delta, symbol, nativeDecimals);
  return `(${delta < 0n ? '−' : '+'}${magnitude})`;
};

type SlotMember = { member: StorageMember; typeLabel: string };

const useSlotMembers = (layout: StorageLayout | undefined): Map<bigint, SlotMember> =>
  useMemo(() => {
    const members = new Map<bigint, SlotMember>();
    for (const member of layout?.storage ?? []) {
      let slot: bigint;
      try {
        slot = parseSlotNumber(member.slot);
      } catch {
        continue;
      }
      if (members.has(slot)) continue;
      members.set(slot, {
        member,
        typeLabel: layout?.types?.[member.type]?.label ?? member.type,
      });
    }
    return members;
  }, [layout]);

function Arrow() {
  return (
    <span className={transferArrowStyle} aria-hidden="true">
      →
    </span>
  );
}

function WordValue({
  chainId,
  word,
  decoded,
}: {
  chainId: number;
  word: Hex;
  decoded: string | null;
}) {
  if (decoded !== null && HEX_ADDRESS_RE.test(decoded)) {
    return (
      <CopyableHash
        value={decoded}
        truncated={truncatedAddress(decoded)}
        href={`/chain/${chainId}/address/${decoded}`}
      />
    );
  }
  return <span title={word}>{decoded ?? compactWord(word)}</span>;
}

function SlotChangeRow({
  chainId,
  change,
  members,
  layoutKnown,
}: {
  chainId: number;
  change: StorageSlotChange;
  members: Map<bigint, SlotMember>;
  layoutKnown: boolean;
}) {
  useLocale();
  const member = members.get(BigInt(change.slotNumber));
  const decode = (word: Hex): string | null =>
    member === undefined
      ? null
      : formatInplaceWordValue(word, member.member.offset, member.typeLabel);
  const slotLabel =
    member !== undefined || change.slotNumber.length <= 8
      ? t('txCards.stateDiff.slotLabel', { slot: change.slotNumber })
      : t('txCards.stateDiff.slotLabel', { slot: compactWord(change.slot) });
  return (
    <div className={stateDiffRowStyle} data-testid="state-diff-slot">
      <span className={stateDiffLabelStyle}>{slotLabel}</span>
      {member !== undefined ? (
        <span className={stateDiffMutedStyle}>
          {t('txCards.stateDiff.slotMember', {
            label: member.member.label,
            type: member.typeLabel,
          })}
        </span>
      ) : layoutKnown ? (
        <span className={stateDiffMutedStyle}>{t('txCards.stateDiff.computedSlot')}</span>
      ) : null}
      <WordValue chainId={chainId} word={change.from} decoded={decode(change.from)} />
      <Arrow />
      <WordValue chainId={chainId} word={change.to} decoded={decode(change.to)} />
    </div>
  );
}

function AccountStorage({ chainId, account }: { chainId: number; account: AccountStateChange }) {
  useLocale();
  const layoutState = useStorageLayout(chainId, account.address);
  const layout = layoutState.data?.found ? layoutState.data.layout : undefined;
  const members = useSlotMembers(layout);
  return (
    <>
      {account.storage.slice(0, VISIBLE_SLOT_ROWS).map(change => (
        <SlotChangeRow
          key={change.slot}
          chainId={chainId}
          change={change}
          members={members}
          layoutKnown={layout !== undefined}
        />
      ))}
      {account.storage.length > VISIBLE_SLOT_ROWS && (
        <p className={stateDiffMutedStyle}>
          {t('txCards.stateDiff.moreSlots', { count: account.storage.length - VISIBLE_SLOT_ROWS })}
        </p>
      )}
    </>
  );
}

function AccountChange({
  chainId,
  account,
  symbol,
  nativeDecimals,
}: {
  chainId: number;
  account: AccountStateChange;
  symbol: string;
  nativeDecimals: number;
}) {
  useLocale();
  return (
    <div className={stateDiffAccountStyle} data-testid="state-diff-account">
      <div className={stateDiffRowStyle}>
        <CopyableHash
          value={account.address}
          truncated={truncatedAddress(account.address)}
          href={`/chain/${chainId}/address/${account.address}`}
        />
        {account.created && (
          <Badge variant="default" size="sm">
            {t('txCards.stateDiff.created')}
          </Badge>
        )}
        {account.deleted && (
          <Badge variant="default" size="sm">
            {t('txCards.stateDiff.deleted')}
          </Badge>
        )}
      </div>
      {account.balance !== null && (
        <div className={stateDiffRowStyle} data-testid="state-diff-balance">
          <span className={stateDiffLabelStyle}>{t('txCards.stateDiff.balance')}</span>
          <span title={t('txCards.unit.weiTitle', { value: account.balance.from.toString() })}>
            {formatValuePrecise(account.balance.from, symbol, nativeDecimals)}
          </span>
          <Arrow />
          <span title={t('txCards.unit.weiTitle', { value: account.balance.to.toString() })}>
            {formatValuePrecise(account.balance.to, symbol, nativeDecimals)}
          </span>
          <span className={stateDiffMutedStyle}>
            {balanceDeltaLabel(account.balance, symbol, nativeDecimals)}
          </span>
        </div>
      )}
      {account.nonce !== null && (
        <div className={stateDiffRowStyle}>
          <span className={stateDiffLabelStyle}>{t('txCards.stateDiff.nonce')}</span>
          <span>{`${account.nonce.from} → ${account.nonce.to}`}</span>
        </div>
      )}
      {account.code !== null && (
        <div className={stateDiffRowStyle}>
          <span className={stateDiffLabelStyle}>{t('txCards.stateDiff.code')}</span>
          <span>{codeChangeLabel(account.code)}</span>
        </div>
      )}
      {account.storage.length > 0 && <AccountStorage chainId={chainId} account={account} />}
    </div>
  );
}

export function StateDiffCard({ chainId, txHash }: { chainId: number; txHash: string }) {
  useLocale();
  const [state, setState] = useState<DiffState>({ phase: 'idle' });

  const {
    expanded,
    toggle: handleToggle,
    handleKeyDown,
    claim,
    isCurrent,
  } = useLazyExpand(`${chainId}:${txHash}`, {
    onFirstExpand: () => {
      void runFetch();
    },
    onReset: () => {
      setState({ phase: 'idle' });
    },
  });

  const runFetch = useCallback(async () => {
    const seq = claim();
    setState({ phase: 'loading' });
    try {
      const diff = await fetchStateDiff(chainId, txHash);
      if (!isCurrent(seq)) return;
      setState(diff.accounts.length === 0 ? { phase: 'empty' } : { phase: 'loaded', diff });
    } catch (err) {
      if (!isCurrent(seq)) return;
      if (isStateDiffUnsupportedError(err)) setState({ phase: 'unsupported' });
      else setState({ phase: 'error', timedOut: err instanceof TimeoutError });
    }
  }, [chainId, txHash, claim, isCurrent]);

  const headerMeta =
    state.phase === 'loaded'
      ? t('txCards.stateDiff.meta', {
          accounts: state.diff.accounts.length,
          slots: countStorageChanges(state.diff),
          source: SOURCE_LABEL[state.diff.source],
        })
      : null;

  const symbol = getChainSymbol(chainId);
  const nativeDecimals = getNativeDecimals(chainId);

  return (
    <Card>
      <CardHeader>
        <LazyCollapsibleHeader
          expanded={expanded}
          onToggle={handleToggle}
          onKeyDown={handleKeyDown}
          testId="state-diff-header"
        >
          <div className={lazyHeaderTitleRowStyle}>
            <CardTitle>{t('txCards.stateDiff.title')}</CardTitle>
            {headerMeta !== null && <span className={lazyHeaderMetaStyle}>{headerMeta}</span>}
          </div>
        </LazyCollapsibleHeader>
      </CardHeader>
      {expanded && (
        <CardContent>
          {state.phase === 'loading' && (
            <p className={stateDiffMutedStyle}>{t('txCards.stateDiff.fetching')}</p>
          )}
          {state.phase === 'unsupported' && (
            <p className={stateDiffMutedStyle} data-testid="state-diff-unsupported">
              {t('txCards.stateDiff.unsupported')}
            </p>
          )}
          {state.phase === 'empty' && (
            <p className={stateDiffMutedStyle} data-testid="state-diff-empty">
              {t('txCards.stateDiff.empty')}
            </p>
          )}
          {state.phase === 'error' && (
            <ErrorState
              message={
                state.timedOut
                  ? t('txCards.stateDiff.timeout', { seconds: STATE_DIFF_BUDGET_MS / 1000 })
                  : t('txCards.stateDiff.fetchFailed')
              }
              onRetry={() => void runFetch()}
            />
          )}
          {state.phase === 'loaded' && (
            <>
              {state.diff.accounts.map(account => (
                <AccountChange
                  key={account.address}
                  chainId={chainId}
                  account={account}
                  symbol={symbol}
                  nativeDecimals={nativeDecimals}
                />
              ))}
              <p className={replayCaveatStyle} data-testid="state-diff-caveat">
                {t('txCards.stateDiff.caveat')}
              </p>
            </>
          )}
        </CardContent>
      )}
    </Card>
  );
}
