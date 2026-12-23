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

const UNSUPPORTED_TEXT =
  'State changes not supported by this RPC — the endpoint implements neither debug_traceTransaction (prestateTracer) nor trace_replayTransaction. Everything else on this page is unaffected.';
const CAVEAT_TEXT =
  'Re-executed by the node from its own state; historical transactions need archive state. Storage rows depend on the node’s tracer — a node with storage capture disabled reports none.';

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

const codeSizeLabel = (code: Hex): string => `${(code.length - 2) / 2} bytes`;

const codeChangeLabel = (change: CodeChange): string => {
  if (change.from === null && change.to !== null) return `deployed · ${codeSizeLabel(change.to)}`;
  if (change.to === null && change.from !== null) {
    return `removed · was ${codeSizeLabel(change.from)}`;
  }
  if (change.from !== null && change.to !== null) {
    return `changed · ${codeSizeLabel(change.from)} → ${codeSizeLabel(change.to)}`;
  }
  return 'changed';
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
  const member = members.get(BigInt(change.slotNumber));
  const decode = (word: Hex): string | null =>
    member === undefined
      ? null
      : formatInplaceWordValue(word, member.member.offset, member.typeLabel);
  const slotLabel =
    member !== undefined || change.slotNumber.length <= 8
      ? `slot ${change.slotNumber}`
      : `slot ${compactWord(change.slot)}`;
  return (
    <div className={stateDiffRowStyle} data-testid="state-diff-slot">
      <span className={stateDiffLabelStyle}>{slotLabel}</span>
      {member !== undefined ? (
        <span className={stateDiffMutedStyle}>
          {`${member.member.label} (${member.typeLabel})`}
        </span>
      ) : layoutKnown ? (
        <span className={stateDiffMutedStyle}>computed slot</span>
      ) : null}
      <WordValue chainId={chainId} word={change.from} decoded={decode(change.from)} />
      <Arrow />
      <WordValue chainId={chainId} word={change.to} decoded={decode(change.to)} />
    </div>
  );
}

function AccountStorage({ chainId, account }: { chainId: number; account: AccountStateChange }) {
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
          {`… ${account.storage.length - VISIBLE_SLOT_ROWS} more storage slots not shown`}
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
            created
          </Badge>
        )}
        {account.deleted && (
          <Badge variant="default" size="sm">
            deleted
          </Badge>
        )}
      </div>
      {account.balance !== null && (
        <div className={stateDiffRowStyle} data-testid="state-diff-balance">
          <span className={stateDiffLabelStyle}>balance</span>
          <span title={`${account.balance.from.toString()} wei`}>
            {formatValuePrecise(account.balance.from, symbol, nativeDecimals)}
          </span>
          <Arrow />
          <span title={`${account.balance.to.toString()} wei`}>
            {formatValuePrecise(account.balance.to, symbol, nativeDecimals)}
          </span>
          <span className={stateDiffMutedStyle}>
            {balanceDeltaLabel(account.balance, symbol, nativeDecimals)}
          </span>
        </div>
      )}
      {account.nonce !== null && (
        <div className={stateDiffRowStyle}>
          <span className={stateDiffLabelStyle}>nonce</span>
          <span>{`${account.nonce.from} → ${account.nonce.to}`}</span>
        </div>
      )}
      {account.code !== null && (
        <div className={stateDiffRowStyle}>
          <span className={stateDiffLabelStyle}>code</span>
          <span>{codeChangeLabel(account.code)}</span>
        </div>
      )}
      {account.storage.length > 0 && <AccountStorage chainId={chainId} account={account} />}
    </div>
  );
}

export function StateDiffCard({ chainId, txHash }: { chainId: number; txHash: string }) {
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
      ? `${state.diff.accounts.length} accounts · ${countStorageChanges(state.diff)} storage slots · ${SOURCE_LABEL[state.diff.source]}`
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
            <CardTitle>State Changes</CardTitle>
            {headerMeta !== null && <span className={lazyHeaderMetaStyle}>{headerMeta}</span>}
          </div>
        </LazyCollapsibleHeader>
      </CardHeader>
      {expanded && (
        <CardContent>
          {state.phase === 'loading' && (
            <p className={stateDiffMutedStyle}>Fetching state changes…</p>
          )}
          {state.phase === 'unsupported' && (
            <p className={stateDiffMutedStyle} data-testid="state-diff-unsupported">
              {UNSUPPORTED_TEXT}
            </p>
          )}
          {state.phase === 'empty' && (
            <p className={stateDiffMutedStyle} data-testid="state-diff-empty">
              No state changes reported.
            </p>
          )}
          {state.phase === 'error' && (
            <ErrorState
              message={
                state.timedOut
                  ? `This RPC did not return state changes within ${STATE_DIFF_BUDGET_MS / 1000} seconds.`
                  : 'Failed to fetch state changes from this RPC.'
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
                {CAVEAT_TEXT}
              </p>
            </>
          )}
        </CardContent>
      )}
    </Card>
  );
}
