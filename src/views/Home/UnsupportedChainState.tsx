import { useEffect, useState } from 'react';
import { css, cx } from '@linaria/core';
import { TypedLink, useMatched } from '@native-router/react';
import { ErrorState } from '@/components/ui/ErrorState';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { AddCustomChainForm } from '@/components/AddCustomChainForm';
import {
  POPULAR_CHAINS,
  ensureBuiltInChainsLoaded,
  getChainInfo,
  getChainName,
} from '@/config/chains';
import { ensureCustomChainsLoaded } from '@/services/customChains';
import { parseChainIdParam } from '@/util/chainParam';
import { getPreferredChainId, redirectReplace } from './Landing';

const ctaRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  flex-wrap: wrap;
  margin-bottom: var(--haze-space-4);
`;

const ctaLink = css`
  display: inline-block;
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  padding: var(--haze-space-2) var(--haze-space-4);
  color: var(--haze-color-text-muted);
  text-decoration: none;
  font-size: var(--haze-text-sm);
  font-family: var(--haze-font-sans);
  cursor: pointer;
  transition: all 0.15s;

  &:hover {
    background: var(--haze-color-bg-muted);
    color: var(--haze-color-text);
    border-color: var(--haze-color-border-hover);
  }
`;

const chainLink = css`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--haze-space-1);
`;

const chainLinkMeta = css`
  font-size: var(--haze-text-xs);
  font-family: var(--haze-font-mono);
  color: var(--haze-color-text-muted);
`;

const chainGrid = css`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: var(--haze-space-2);
`;

const connectHint = css`
  margin: 0 0 var(--haze-space-3);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
`;

export function UnsupportedChainState({
  chainId,
  rawChainId,
}: {
  chainId: number;
  rawChainId?: string;
}) {
  const { router } = useMatched();

  const preferredChainId = getPreferredChainId();
  const preferredChainName = getChainName(preferredChainId);

  const invalidId =
    rawChainId !== undefined ? parseChainIdParam(rawChainId) === null : !Number.isFinite(chainId);
  const namedParam = rawChainId !== undefined ? `"${rawChainId}"` : 'the value in this URL';

  const [resolution, setResolution] = useState<'resolving' | 'settled'>(
    invalidId ? 'settled' : 'resolving',
  );
  useEffect(() => {
    if (invalidId) return;
    let cancelled = false;
    Promise.all([ensureCustomChainsLoaded(), ensureBuiltInChainsLoaded()]).finally(() => {
      if (!cancelled) setResolution('settled');
    });
    return () => {
      cancelled = true;
    };
  }, [invalidId]);
  const resolvedChainId =
    resolution === 'settled' && !invalidId ? (getChainInfo(chainId)?.id ?? null) : null;

  useEffect(() => {
    if (resolvedChainId !== null) {
      redirectReplace(router, `/chain/${resolvedChainId}`).catch(() => undefined);
    }
  }, [resolvedChainId, router]);

  const openRegisteredChain = (targetChainId: number) => {
    redirectReplace(router, `/chain/${targetChainId}`).catch(() => undefined);
  };

  const message = invalidId
    ? `Invalid chain ID: ${namedParam} is not a valid chain ID (expected a decimal number like 1 or 11155111), so no chain data can be shown.`
    : `Chain not supported: this explorer has no configuration for chain ID ${chainId}, so none of its data can be shown.`;

  if (resolution === 'resolving') {
    return <ErrorState message={`Resolving chain ID ${chainId}…`} />;
  }
  if (resolvedChainId !== null) {
    return <ErrorState message={`Opening chain ${getChainName(resolvedChainId)}…`} />;
  }

  return (
    <div>
      <ErrorState message={message} />
      <div className={ctaRow}>
        <TypedLink to={`/chain/${preferredChainId}`} className={ctaLink}>
          {preferredChainId === 1 ? 'Go to Mainnet' : `Go to ${preferredChainName}`}
        </TypedLink>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Open a supported chain</CardTitle>
        </CardHeader>
        <CardContent>
          <div className={chainGrid}>
            {POPULAR_CHAINS.map(chain => (
              <TypedLink
                key={chain.id}
                to={`/chain/${chain.id}`}
                className={cx(ctaLink, chainLink)}
              >
                <span>{getChainName(chain.id)}</span>
                <span className={chainLinkMeta}>Chain ID: {chain.id}</span>
              </TypedLink>
            ))}
          </div>
        </CardContent>
      </Card>
      {!invalidId && (
        <Card>
          <CardHeader>
            <CardTitle>Connect this chain via RPC</CardTitle>
          </CardHeader>
          <CardContent>
            <p className={connectHint}>
              {'Running a chain this explorer does not know (anvil, hardhat, a private node)? '}
              {'Point it at the RPC endpoint — the explorer asks the endpoint for its chain ID '}
              and registers everything from there.
            </p>
            <AddCustomChainForm
              expectedChainId={chainId}
              onAdded={chain => openRegisteredChain(chain.chainId)}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
