import type { ReactNode } from 'react';
import { css, cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { Alert } from 'haze-ui';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Collapsible } from '@/components/ui/Collapsible';
import { linkStyle, monoStyle } from '@/components/ui/DataTable';
import { fetchCallTraceTree } from '@/util/callTraceRpc';
import { errorMessage } from '@/util/errorHandler';
import { formatHash } from '@/util/format';
import {
  shortTraceFailureMessage,
  type FailedTraceTx,
  type TraceTxOutcome,
} from '@/util/internalTxScan';
import { isTraceUnsupportedError, type CallTraceNode } from '@/util/traceFormat';
import { t, tPlural, useLocale } from '@/i18n';
import { richMessage } from '@/i18n/rich';

export async function traceOneTxOutcome<Row>(
  chainId: number,
  hash: string,
  flattenTraced: (root: CallTraceNode) => { rows: Row[]; truncated: boolean },
): Promise<TraceTxOutcome<Row>> {
  try {
    const root = await fetchCallTraceTree(chainId, hash);
    if (root === null) return { hash, status: 'traced', rows: [], truncated: false };
    const { rows, truncated } = flattenTraced(root);
    return { hash, status: 'traced', rows, truncated };
  } catch (err) {
    const message = errorMessage(err);
    return isTraceUnsupportedError(err)
      ? { hash, status: 'unsupported', message }
      : { hash, status: 'failed', message };
  }
}

export const summaryLine = css`
  margin: 0 0 var(--haze-space-2);
  font-size: var(--haze-text-xs);
`;

export const muted = css`
  color: var(--haze-color-text-muted);
`;

const failedTxsCard = css`
  margin-top: var(--haze-space-3);
`;

const failedTxRow = cx(
  monoStyle,
  css`
    overflow-wrap: anywhere;
    margin-bottom: var(--haze-space-1);
  `,
);

const retryRow = css`
  margin-top: var(--haze-space-3);
`;

// The honest "row/depth cap" note shared by the address and block surfaces.
export function TruncatedListNote({ testId }: { testId?: string }) {
  useLocale();
  return (
    <p className={summaryLine} data-testid={testId}>
      {t('blocks.internalTxns.truncatedListNote')}
    </p>
  );
}

function RetryRow({
  onRetry,
  children = t('common.retry'),
}: {
  onRetry: () => void;
  children?: ReactNode;
}) {
  useLocale();
  return (
    <div className={retryRow}>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        {children}
      </Button>
    </div>
  );
}

export const depthCell = cx(
  muted,
  monoStyle,
);

type FailedTracesCollapsibleProps = {
  failures: FailedTraceTx[];
  chainId: number;
  onRetry: () => void;
};

export function FailedTracesCollapsible({ failures, chainId, onRetry }: FailedTracesCollapsibleProps) {
  useLocale();
  return (
    <>
      <Collapsible
        className={failedTxsCard}
        title={t('blocks.internalTxns.counted', {
          count: failures.length,
          unit: tPlural('blocks.internalTxns.unit.traceFailure', failures.length),
        })}
        badge={(
          <Badge variant="warning" size="sm">
            {t('blocks.internalTxns.badge.failed')}
          </Badge>
        )}
      >
        {failures.map(failure => (
          <div key={failure.hash} className={failedTxRow}>
            <TypedLink
              to={`/chain/${chainId}/tx/${failure.hash}`}
              className={linkStyle}
              title={failure.hash}
            >
              {formatHash(failure.hash)}
            </TypedLink>{' '}
            — {shortTraceFailureMessage(failure.message)}
          </div>
        ))}
      </Collapsible>
      <RetryRow onRetry={onRetry}>{t('blocks.internalTxns.retryFailed')}</RetryRow>
    </>
  );
}

// The honest "this RPC cannot trace" notice shared by the address and block surfaces.
export function TraceUnsupportedNotice({ testId, onRetry }: { testId: string; onRetry: () => void }) {
  useLocale();
  return (
    <div data-testid={testId}>
      <Alert variant="info">
        {richMessage('blocks.internalTxns.unsupported', {
          method: <code>debug_traceTransaction</code>,
        })}
      </Alert>
      <RetryRow onRetry={onRetry} />
    </div>
  );
}
