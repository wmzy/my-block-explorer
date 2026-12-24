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
import { t, useLocale } from '@/i18n';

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
  useLocale();

  const preferredChainId = getPreferredChainId();
  const preferredChainName = getChainName(preferredChainId);

  const invalidId =
    rawChainId !== undefined ? parseChainIdParam(rawChainId) === null : !Number.isFinite(chainId);
  const namedParam = rawChainId !== undefined ? `"${rawChainId}"` : t('home.unsupported.urlValue');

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
    ? t('home.unsupported.invalid', { param: namedParam })
    : t('home.unsupported.notSupported', { id: chainId });

  if (resolution === 'resolving') {
    return <ErrorState message={t('home.unsupported.resolving', { id: chainId })} />;
  }
  if (resolvedChainId !== null) {
    return (
      <ErrorState message={t('home.unsupported.opening', { chain: getChainName(resolvedChainId) })} />
    );
  }

  return (
    <div>
      <ErrorState message={message} />
      <div className={ctaRow}>
        <TypedLink to={`/chain/${preferredChainId}`} className={ctaLink}>
          {preferredChainId === 1
            ? t('home.unsupported.goMainnet')
            : t('home.unsupported.goChain', { chain: preferredChainName })}
        </TypedLink>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{t('home.unsupported.openSupported')}</CardTitle>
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
                <span className={chainLinkMeta}>
                  {t('home.unsupported.chainId', { id: chain.id })}
                </span>
              </TypedLink>
            ))}
          </div>
        </CardContent>
      </Card>
      {!invalidId && (
        <Card>
          <CardHeader>
            <CardTitle>{t('home.unsupported.connectTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className={connectHint}>{t('home.unsupported.connectHint')}</p>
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
