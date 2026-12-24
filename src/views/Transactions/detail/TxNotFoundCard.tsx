import { TypedLink } from '@native-router/react';

import { CopyableHash } from '@/components/ui/CopyableHash';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { linkStyle, monoStyle } from '@/components/ui/DataTable';

import { POPULAR_CHAINS, getChainName } from '@/config/chains';
import { t, useLocale } from '@/i18n';
import { richMessage } from '@/i18n/rich';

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
  useLocale();
  const otherPopularChains = POPULAR_CHAINS.filter(chain => chain.id !== chainId).slice(0, 4);
  const recheckChains = otherPopularChains.flatMap((chain, index) => [
    ...(index > 0 ? [', '] : []),
    <button
      key={chain.id}
      type="button"
      className={notFoundActionButtonStyle}
      onClick={() => onChainChange(chain.id)}
    >
      {chain.name}
    </button>,
  ]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('txCards.notFound.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <p>
          <CopyableHash
            value={txHash}
            truncated={`${txHash.slice(0, 10)}…${txHash.slice(-8)}`}
            className={monoStyle}
          />
        </p>
        <p>{t('txCards.notFound.lead', { chain: getChainName(chainId) })}</p>
        <ul className={notFoundListStyle}>
          <li>
            {richMessage('txCards.notFound.pendingBody', {
              lead: <strong>{t('txCards.notFound.pendingLead')}</strong>,
              retry: (
                <button type="button" className={notFoundActionButtonStyle} onClick={onRetry}>
                  {t('txCards.notFound.tryAgain')}
                </button>
              ),
            })}
          </li>
          <li>
            {richMessage('txCards.notFound.networkBody', {
              lead: <strong>{t('txCards.notFound.networkLead')}</strong>,
              recheck:
                recheckChains.length > 0
                  ? richMessage('txCards.notFound.recheck', { chains: recheckChains })
                  : '',
              link: (
                <TypedLink to="/search" className={linkStyle}>
                  {t('txCards.notFound.searchLink')}
                </TypedLink>
              ),
            })}
          </li>
          <li>
            {richMessage('txCards.notFound.reorgedBody', {
              lead: <strong>{t('txCards.notFound.reorgedLead')}</strong>,
              link: (
                <TypedLink to={`/chain/${chainId}/blocks`} className={linkStyle}>
                  {t('txCards.notFound.blockListLink')}
                </TypedLink>
              ),
            })}
          </li>
        </ul>
      </CardContent>
    </Card>
  );
}
