import { getChainName } from '../config/chains';
import { HELP_SECTION_DESCRIPTION, findHelpTopic } from '../views/Help/helpContent';
import { parseChainIdParam } from './chainParam';

const FALLBACK_TITLE = 'My Block Explorer';

const shortHash = (value: string): string => `${value.slice(0, 10)}…`;

// The ?chain= query as a known chain id, or null.
const searchChainId = (search: string): number | null =>
  parseChainIdParam(new URLSearchParams(search).get('chain') ?? undefined);

// `_locale` is threaded from DocumentTitle so a language switch re-runs the effect today;
// the catalog-backed titles land when metaDescribe is extracted (i18n wave W6).
export function deriveDocumentTitle(
  pathname: string,
  search: string,
  _locale: string = 'en',
): string {
  const segments = pathname.split('/').filter(Boolean);

  if (segments[0] === 'search') {
    const chainId = searchChainId(search);
    return chainId !== null ? `Search · ${getChainName(chainId)}` : 'Search · Explorer';
  }

  if (segments[0] === 'about' && segments[1] === 'coverage' && segments.length === 2) {
    return `Data Coverage — ${FALLBACK_TITLE}`;
  }

  if (segments[0] === 'tools' && segments.length === 1) {
    return `Tools — ${FALLBACK_TITLE}`;
  }
  if (segments[0] === 'help' && segments.length === 1) {
    return `Help — ${FALLBACK_TITLE}`;
  }
  if (segments[0] === 'help' && segments.length === 2) {
    const topic = findHelpTopic(segments[1]);
    return topic === undefined ? FALLBACK_TITLE : `${topic.title} — ${FALLBACK_TITLE}`;
  }

  if (segments[0] !== 'chain' || segments.length < 2) return FALLBACK_TITLE;

  const chainId = parseChainIdParam(segments[1]);
  if (chainId === null) return FALLBACK_TITLE;
  const chainName = getChainName(chainId);

  switch (segments[2]) {
    case undefined:
      return `${chainName} Explorer`;
    case 'blocks':
      return `${chainName} Blocks`;
    case 'transactions':
      return `${chainName} Transactions`;
    case 'pending':
      return `Pending Transactions · ${chainName}`;
    case 'contracts':
      return `${chainName} Contracts`;
    case 'charts':
      return `${chainName} Charts`;
    case 'block':
      return segments[3] ? `Block #${segments[3]} · ${chainName}` : FALLBACK_TITLE;
    case 'tx':
      return segments[3] ? `Tx ${shortHash(segments[3])} · ${chainName}` : FALLBACK_TITLE;
    case 'address':
      return segments[3] ? `Address ${shortHash(segments[3])} · ${chainName}` : FALLBACK_TITLE;
    case 'token':
      return segments[3] ? `Token ${shortHash(segments[3])} · ${chainName}` : FALLBACK_TITLE;
    case 'contract':
      return segments[3] ? `Contract ${shortHash(segments[3])} · ${chainName}` : FALLBACK_TITLE;
    default:
      return FALLBACK_TITLE;
  }
}

const FALLBACK_DESCRIPTION =
  'A modern blockchain explorer for Ethereum and compatible networks — blocks, transactions, addresses and contracts.';

export function deriveMetaDescription(
  pathname: string,
  search: string,
  _locale: string = 'en',
): string {
  const segments = pathname.split('/').filter(Boolean);

  if (segments[0] === 'search') {
    const chainId = searchChainId(search);
    return chainId !== null
      ? `Search blocks, transactions, addresses and contracts on ${getChainName(chainId)}.`
      : 'Search blocks, transactions, addresses and contracts across chains.';
  }

  if (segments[0] === 'about' && segments[1] === 'coverage' && segments.length === 2) {
    return 'What the data-coverage levels — live, cached, discovered, sampled, partial and unavailable — mean in this explorer, and why its numbers can differ from full-indexer explorers.';
  }

  if (segments[0] === 'tools' && segments.length === 1) {
    return 'Every tool this explorer ships on one page — chain pages, search, signatures, the SQL console, the ops dashboard and where to find backup & restore.';
  }
  if (segments[0] === 'help' && segments.length === 1) {
    return HELP_SECTION_DESCRIPTION;
  }
  if (segments[0] === 'help' && segments.length === 2) {
    return findHelpTopic(segments[1])?.summary ?? HELP_SECTION_DESCRIPTION;
  }

  if (segments[0] !== 'chain' || segments.length < 2) return FALLBACK_DESCRIPTION;

  const chainId = parseChainIdParam(segments[1]);
  const chainNoun = chainId !== null ? getChainName(chainId) : 'the chain';

  switch (segments[2]) {
    case undefined:
      return `Explore ${chainNoun}: latest blocks, transactions, gas and chain stats.`;
    case 'blocks':
      return `Browse the latest blocks on ${chainNoun}.`;
    case 'transactions':
      return `Browse the latest transactions on ${chainNoun}.`;
    case 'pending':
      return `Pending (unconfirmed) transactions in this node's transaction pool on ${chainNoun}.`;
    case 'contracts':
      return `Browse the explorer's cached contracts on ${chainNoun}.`;
    case 'charts':
      return `Daily chain charts for ${chainNoun} — blocks per day, block time, gas usage and gas prices (sampled from RPC).`;
    case 'block':
      return segments[3]
        ? `View block #${segments[3]} on ${chainNoun} — transactions, gas used and more.`
        : FALLBACK_DESCRIPTION;
    case 'tx':
      return segments[3]
        ? `View transaction ${shortHash(segments[3])} on ${chainNoun} — block, gas, status and decoded calls.`
        : FALLBACK_DESCRIPTION;
    case 'address':
      return segments[3]
        ? `View address ${shortHash(segments[3])} on ${chainNoun} — balance, nonce, transactions and token holdings.`
        : FALLBACK_DESCRIPTION;
    case 'token':
      return segments[3]
        ? `View token ${shortHash(segments[3])} on ${chainNoun} — overview, transfers, holders and mint/burn totals.`
        : FALLBACK_DESCRIPTION;
    case 'contract':
      return segments[3]
        ? `View contract ${shortHash(segments[3])} on ${chainNoun} — source, ABI, events and interaction.`
        : FALLBACK_DESCRIPTION;
    default:
      return FALLBACK_DESCRIPTION;
  }
}

export function isDerivableMetaPath(pathname: string, search: string): boolean {
  return (
    deriveDocumentTitle(pathname, search) !== FALLBACK_TITLE ||
    deriveMetaDescription(pathname, search) !== FALLBACK_DESCRIPTION
  );
}
