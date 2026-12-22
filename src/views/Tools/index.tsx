import { css } from '@linaria/core';
import { TypedLink } from '@native-router/react';

import TopNavigation from '@/components/TopNavigation';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { PageContainer, PageHeader } from '@/components/ui/PageLayout';
import { getChainName } from '@/config/chains';
import { readRememberedChainId } from '@/views/Home/Landing';
import { useChainlessNav } from '@/views/chainNav';

export type ToolCard = {
  id: string;
  title: string;
  description: string;
  href: string | null;
  admin: boolean;
  scopeNote?: string;
  unavailableNote?: string;
};

export const NO_CHAIN_REMEMBERED_NOTE =
  'No chain remembered yet — open any chain page first, then this card links there.';

export function buildToolCards(
  rememberedChainId: number | undefined,
  chainName: string | undefined,
): ToolCard[] {
  const chainPrefix = rememberedChainId === undefined ? null : `/chain/${rememberedChainId}`;
  const scopeNote =
    rememberedChainId === undefined
      ? undefined
      : `${chainName ?? `Chain ${rememberedChainId}`} · remembered chain`;

  const chainCard = (id: string, suffix: string, title: string, description: string): ToolCard => ({
    id,
    title,
    description,
    href: chainPrefix === null ? null : `${chainPrefix}${suffix}`,
    admin: false,
    scopeNote,
    unavailableNote: chainPrefix === null ? NO_CHAIN_REMEMBERED_NOTE : undefined,
  });

  return [
    chainCard('blocks', '/blocks', 'Blocks', 'Recent blocks with finality labels and details.'),
    chainCard(
      'transactions',
      '/transactions',
      'Transactions',
      'Latest transactions with decoded method names.',
    ),
    chainCard(
      'pending',
      '/pending',
      'Pending',
      'The node\'s own pending pool (txpool) — live RPC, honest unsupported state when the node keeps it private.',
    ),
    chainCard(
      'broadcast',
      '/broadcast',
      'Broadcast',
      'Publish a locally signed raw transaction through the RPC this explorer uses for the chain, with a pre-flight decode.',
    ),
    chainCard(
      'contracts',
      '/contracts',
      'Contracts',
      'Directory of contracts cached by this explorer — verified sources, storage layouts, event indexing.',
    ),
    chainCard(
      'tokens',
      '/tokens',
      'Tokens',
      'Known tokens plus tokens opened in this browser, priced where DefiLlama resolves them.',
    ),
    chainCard(
      'charts',
      '/charts',
      'Charts',
      'Daily charts sampled client-side from RPC — the page labels its own sampling basis.',
    ),
    chainCard(
      'watchlist',
      '',
      'Watchlist',
      'Saved addresses with live activity and optional webhook delivery — the watchlist section on the chain home page.',
    ),
    {
      id: 'search',
      title: 'Search',
      description:
        'Cross-chain search through the backend index: addresses, blocks, transactions, tokens.',
      href: '/search',
      admin: false,
    },
    {
      id: 'signatures',
      title: 'Signatures',
      description: 'Resolve function selectors and event topic0 hashes (openchain-backed lookup).',
      href: '/signatures',
      admin: false,
    },
    {
      id: 'coverage',
      title: 'Coverage legend',
      description:
        'What the live / cached-immutable / discovered / sampled chips on every page mean.',
      href: '/about/coverage',
      admin: false,
    },
    {
      id: 'help',
      title: 'Help',
      description:
        'How this explorer works and what its data means — getting started, navigation and shortcuts, addresses, contracts, tokens, storage, RPC settings, a glossary and an FAQ.',
      href: '/help',
      admin: false,
    },
    {
      id: 'sql',
      title: 'SQL console',
      description:
        'Read-only, admin-gated queries against the explorer\'s main DuckDB (every chain\'s indexed rows). Not chain-scoped.',
      href: '/sql',
      admin: true,
    },
    {
      id: 'ops',
      title: 'Ops',
      description:
        'Operator dashboard: storage sizes, indexing/watch/deep-scan status, rate limits and backup guidance. Opt-in admin tier.',
      href: '/ops',
      admin: true,
    },
    {
      id: 'backup',
      title: 'Backup & restore',
      description:
        'Lives in the settings modal — open the ⚙️ RPC button in the top bar; backup & restore is a tab there. It is not a separate page.',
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
          title="Tools"
          chainInfo="Every tool in this explorer on one page. Chain tools follow the chain you were browsing; admin tools are marked with a chip."
        />
        <p className={paletteHint}>
          On a keyboard? Press Ctrl/Cmd+K anywhere for the command palette — the cards below are the
          full list and the touch-friendly way in.
        </p>
        <div className={grid}>
          {cards.map(card => (
            <Card key={card.id} className={cardStyle}>
              <CardHeader>
                <div className={cardTitleRow}>
                  <CardTitle>{card.title}</CardTitle>
                  {card.admin && (
                    <Badge variant="default" size="sm">
                      admin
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
                      aria-label={`Open ${card.title}`}
                    >
                      Open →
                    </TypedLink>
                  ) : card.unavailableNote !== undefined ? (
                    <div className={unavailableNoteStyle}>{card.unavailableNote}</div>
                  ) : (
                    <div className={infoNoteStyle}>
                      No separate page — see the description above for where this lives.
                    </div>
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
