import { Fragment } from 'react';
import { TypedLink } from '@native-router/react';

import { CopyableHash } from '@/components/ui/CopyableHash';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { linkStyle, monoStyle } from '@/components/ui/DataTable';

import { POPULAR_CHAINS, getChainName } from '@/config/chains';

import { notFoundActionButtonStyle, notFoundListStyle } from './styles';

export function TxNotFoundCard({
  txHash,
  chainId,
  onChainChange,
  onRetry,
}: {
  txHash: string;
  chainId: number;
  onChainChange: (newChainId: number) => void;
  onRetry: () => void;
}) {
  const otherPopularChains = POPULAR_CHAINS.filter(chain => chain.id !== chainId).slice(0, 4);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Transaction Not Found</CardTitle>
      </CardHeader>
      <CardContent>
        <p>
          <CopyableHash
            value={txHash}
            truncated={`${txHash.slice(0, 10)}…${txHash.slice(-8)}`}
            className={monoStyle}
          />
        </p>
        <p>
          {`No transaction with this hash is known to ${getChainName(chainId)}. This usually means one of three things:`}
        </p>
        <ul className={notFoundListStyle}>
          <li>
            <strong>Still pending.</strong> The transaction was broadcast but not mined yet, or this
            explorer&apos;s indexer has not reached its block. Give it a minute, then{' '}
            <button type="button" className={notFoundActionButtonStyle} onClick={onRetry}>
              try again
            </button>
            .
          </li>
          <li>
            <strong>Different network.</strong> A transaction hash only exists on the chain it was
            signed for. Use the chain selector above
            {otherPopularChains.length > 0 && (
              <>
                , re-check this hash on{' '}
                {otherPopularChains.map((chain, index) => (
                  <Fragment key={chain.id}>
                    {index > 0 && ', '}
                    <button
                      type="button"
                      className={notFoundActionButtonStyle}
                      onClick={() => onChainChange(chain.id)}
                    >
                      {chain.name}
                    </button>
                  </Fragment>
                ))}
              </>
            )}
            , or{' '}
            <TypedLink to="/search" className={linkStyle}>
              search across chains
            </TypedLink>
            .
          </li>
          <li>
            <strong>Reorged out.</strong> The transaction was once confirmed but its block was
            orphaned in a chain reorganization. If you know its block number, open{' '}
            <TypedLink to={`/chain/${chainId}/blocks`} className={linkStyle}>
              the block list
            </TypedLink>{' '}
            and check whether that block still contains it.
          </li>
        </ul>
      </CardContent>
    </Card>
  );
}
