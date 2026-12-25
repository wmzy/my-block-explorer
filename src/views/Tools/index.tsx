import { css } from '@linaria/core';
import { TypedLink } from '@native-router/react';

import TopNavigation from '@/components/TopNavigation';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { getChainName } from '@/config/chains';
import { readRememberedChainId } from '@/views/Home/Landing';
import { useChainlessNav } from '@/views/chainNav';
import { t, useLocale } from '@/i18n';

export type ToolCard = {
  id: string;
  title: string;
  description: string;
  href: string | null;
  admin: boolean;
  scopeNote?: string;
  unavailableNote?: string;
};

function noChainRememberedNote(): string {
  return t('tools.noChainRemembered');
}

export function buildToolCards(
  rememberedChainId: number | undefined,
  chainName: string | undefined,
): ToolCard[] {
  const chainPrefix = rememberedChainId === undefined ? null : `/chain/${rememberedChainId}`;
  const chainLabel =
    rememberedChainId === undefined
      ? undefined
      : (chainName ?? t('tools.chainFallback', { id: rememberedChainId }));
  const scopeNote =
    rememberedChainId === undefined || chainLabel === undefined
      ? undefined
      : t('tools.scopeNote', { chain: chainLabel });

  const chainCard = (id: string, suffix: string, title: string, description: string): ToolCard => ({
    id,
    title,
    description,
    href: chainPrefix === null ? null : `${chainPrefix}${suffix}`,
    admin: false,
    scopeNote,
    unavailableNote: chainPrefix === null ? noChainRememberedNote() : undefined,
  });

  return [
    chainCard(
      'blocks',
      '/blocks',
      t('tools.card.blocks.title'),
      t('tools.card.blocks.description'),
    ),
    chainCard(
      'transactions',
      '/transactions',
      t('tools.card.transactions.title'),
      t('tools.card.transactions.description'),
    ),
    chainCard(
      'pending',
      '/pending',
      t('tools.card.pending.title'),
      t('tools.card.pending.description'),
    ),
    chainCard(
      'broadcast',
      '/broadcast',
      t('tools.card.broadcast.title'),
      t('tools.card.broadcast.description'),
    ),
    chainCard(
      'contracts',
      '/contracts',
      t('tools.card.contracts.title'),
      t('tools.card.contracts.description'),
    ),
    chainCard(
      'tokens',
      '/tokens',
      t('tools.card.tokens.title'),
      t('tools.card.tokens.description'),
    ),
    chainCard(
      'charts',
      '/charts',
      t('tools.card.charts.title'),
      t('tools.card.charts.description'),
    ),
    chainCard(
      'watchlist',
      '',
      t('tools.card.watchlist.title'),
      t('tools.card.watchlist.description'),
    ),
    {
      id: 'search',
      title: t('tools.card.search.title'),
      description: t('tools.card.search.description'),
      href: '/search',
      admin: false,
    },
    {
      id: 'signatures',
      title: t('tools.card.signatures.title'),
      description: t('tools.card.signatures.description'),
      href: '/signatures',
      admin: false,
    },
    {
      id: 'coverage',
      title: t('tools.card.coverage.title'),
      description: t('tools.card.coverage.description'),
      href: '/about/coverage',
      admin: false,
    },
    {
      id: 'help',
      title: t('tools.card.help.title'),
      description: t('tools.card.help.description'),
      href: '/help',
      admin: false,
    },
    {
      id: 'sql',
      title: t('tools.card.sql.title'),
      description: t('tools.card.sql.description'),
      href: '/sql',
      admin: true,
    },
    {
      id: 'ops',
      title: t('tools.card.ops.title'),
      description: t('tools.card.ops.description'),
      href: '/ops',
      admin: true,
    },
    {
      id: 'backup',
      title: t('tools.card.backup.title'),
      description: t('tools.card.backup.description'),
      href: null,
      admin: false,
    },
  ];
}

const grid = css`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: var(--haze-space-4);
  align-items: stretch;
`;

const cardStyle = css`
  display: flex;
  flex-direction: column;
`;

const cardTitleRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
`;

const scopeNoteStyle = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const cardBody = css`
  flex: 1;
`;

const cardFooter = css`
  margin-top: var(--haze-space-3);
`;

const openLink = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-primary);
  text-decoration: none;
`;

const unavailableNoteStyle = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  font-style: italic;
`;

const infoNoteStyle = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const paletteHint = css`
  margin-top: var(--haze-space-2);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
`;

export default function Tools() {
  useLocale();
  const remembered = readRememberedChainId();
  const { navChainId, handleNavChainChange } = useChainlessNav();

  const cards = buildToolCards(
    remembered,
    remembered === undefined ? undefined : getChainName(remembered),
  );

  return (
    <>
      <TopNavigation currentChainId={navChainId} onChainChange={handleNavChainChange} />
      <PageContainer>
        <PageHeader
          title={t('tools.pageTitle')}
          chainInfo={t('tools.pageInfo')}
        />
        <p className={paletteHint}>{t('tools.paletteHint')}</p>
        <div className={grid}>
          {cards.map(card => (
            <Card key={card.id} className={cardStyle}>
              <CardHeader>
                <div className={cardTitleRow}>
                  <CardTitle>{card.title}</CardTitle>
                  {card.admin && (
                    <Badge variant="default" size="sm">
                      {t('tools.adminBadge')}
                    </Badge>
                  )}
                </div>
                {card.scopeNote !== undefined && (
                  <div className={scopeNoteStyle}>{card.scopeNote}</div>
                )}
                <CardDescription>{card.description}</CardDescription>
              </CardHeader>
              <CardContent className={cardBody}>
                <div className={cardFooter}>
                  {card.href !== null ? (
                    <TypedLink
                      to={card.href}
                      className={openLink}
                      aria-label={t('tools.openAria', { title: card.title })}
                    >
                      {t('tools.open')}
                    </TypedLink>
                  ) : card.unavailableNote !== undefined ? (
                    <div className={unavailableNoteStyle}>{card.unavailableNote}</div>
                  ) : (
                    <div className={infoNoteStyle}>{t('tools.inPageNote')}</div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </PageContainer>
    </>
  );
}
