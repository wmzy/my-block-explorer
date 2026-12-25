import { getChainName } from '../config/chains';
import { findHelpTopic, getHelpContent } from '../views/Help/helpContent';
import { translateIn } from '../i18n/locale';
import { parseChainIdParam } from './chainParam';

const FALLBACK_TITLE = 'My Block Explorer';

const shortHash = (value: string): string => `${value.slice(0, 10)}…`;

// The ?chain= query as a known chain id, or null.
const searchChainId = (search: string): number | null =>
  parseChainIdParam(new URLSearchParams(search).get('chain') ?? undefined);

export function deriveDocumentTitle(
  pathname: string,
  search: string,
  locale: string = 'en',
): string {
  const loc = locale === 'zh-CN' ? 'zh-CN' : 'en';
  const segments = pathname.split('/').filter(Boolean);

  if (segments[0] === 'search') {
    const chainId = searchChainId(search);
    return chainId !== null
      ? translateIn(loc, 'meta.searchWithChain', { chain: getChainName(chainId) })
      : translateIn(loc, 'meta.searchNoChain');
  }

  if (segments[0] === 'about' && segments[1] === 'coverage' && segments.length === 2) {
    return translateIn(loc, 'meta.dataCoverage', { app: FALLBACK_TITLE });
  }

  if (segments[0] === 'tools' && segments.length === 1) {
    return translateIn(loc, 'meta.tools', { app: FALLBACK_TITLE });
  }
  if (segments[0] === 'help' && segments.length === 1) {
    return translateIn(loc, 'meta.help', { app: FALLBACK_TITLE });
  }
  if (segments[0] === 'help' && segments.length === 2) {
    const topic = findHelpTopic(segments[1], loc);
    return topic === undefined
      ? FALLBACK_TITLE
      : translateIn(loc, 'meta.helpTopic', { topic: topic.title, app: FALLBACK_TITLE });
  }

  if (segments[0] !== 'chain' || segments.length < 2) return FALLBACK_TITLE;

  const chainId = parseChainIdParam(segments[1]);
  if (chainId === null) return FALLBACK_TITLE;
  const chainName = getChainName(chainId);

  switch (segments[2]) {
    case undefined:
      return translateIn(loc, 'meta.chainHome', { chain: chainName });
    case 'blocks':
      return translateIn(loc, 'meta.chainBlocks', { chain: chainName });
    case 'transactions':
      return translateIn(loc, 'meta.chainTransactions', { chain: chainName });
    case 'pending':
      return translateIn(loc, 'meta.chainPending', { chain: chainName });
    case 'contracts':
      return translateIn(loc, 'meta.chainContracts', { chain: chainName });
    case 'charts':
      return translateIn(loc, 'meta.chainCharts', { chain: chainName });
    case 'block':
      return segments[3]
        ? translateIn(loc, 'meta.block', { n: segments[3], chain: chainName })
        : FALLBACK_TITLE;
    case 'tx':
      return segments[3]
        ? translateIn(loc, 'meta.tx', {
            hash: shortHash(segments[3]),
            chain: chainName,
          })
        : FALLBACK_TITLE;
    case 'address':
      return segments[3]
        ? translateIn(loc, 'meta.address', {
            hash: shortHash(segments[3]),
            chain: chainName,
          })
        : FALLBACK_TITLE;
    case 'token':
      return segments[3]
        ? translateIn(loc, 'meta.token', {
            hash: shortHash(segments[3]),
            chain: chainName,
          })
        : FALLBACK_TITLE;
    case 'contract':
      return segments[3]
        ? translateIn(loc, 'meta.contract', {
            hash: shortHash(segments[3]),
            chain: chainName,
          })
        : FALLBACK_TITLE;
    default:
      return FALLBACK_TITLE;
  }
}

export function deriveMetaDescription(
  pathname: string,
  search: string,
  locale: string = 'en',
): string {
  const loc = locale === 'zh-CN' ? 'zh-CN' : 'en';
  const segments = pathname.split('/').filter(Boolean);

  if (segments[0] === 'search') {
    const chainId = searchChainId(search);
    return chainId !== null
      ? translateIn(loc, 'meta.desc.searchChain', { chain: getChainName(chainId) })
      : translateIn(loc, 'meta.desc.searchAll');
  }

  if (segments[0] === 'about' && segments[1] === 'coverage' && segments.length === 2) {
    return translateIn(loc, 'meta.desc.coverage');
  }

  if (segments[0] === 'tools' && segments.length === 1) {
    return translateIn(loc, 'meta.desc.tools');
  }
  if (segments[0] === 'help' && segments.length === 1) {
    return getHelpContent(loc).sectionDescription;
  }
  if (segments[0] === 'help' && segments.length === 2) {
    return (
      findHelpTopic(segments[1], loc)?.summary ?? getHelpContent(loc).sectionDescription
    );
  }

  if (segments[0] !== 'chain' || segments.length < 2) {
    return translateIn(loc, 'meta.desc.fallback');
  }

  const chainId = parseChainIdParam(segments[1]);
  const chainNoun =
    chainId !== null ? getChainName(chainId) : translateIn(loc, 'meta.chainFallback');

  switch (segments[2]) {
    case undefined:
      return translateIn(loc, 'meta.desc.chainHome', { chain: chainNoun });
    case 'blocks':
      return translateIn(loc, 'meta.desc.blocks', { chain: chainNoun });
    case 'transactions':
      return translateIn(loc, 'meta.desc.transactions', { chain: chainNoun });
    case 'pending':
      return translateIn(loc, 'meta.desc.pending', { chain: chainNoun });
    case 'contracts':
      return translateIn(loc, 'meta.desc.contracts', { chain: chainNoun });
    case 'charts':
      return translateIn(loc, 'meta.desc.charts', { chain: chainNoun });
    case 'block':
      return segments[3]
        ? translateIn(loc, 'meta.desc.block', { n: segments[3], chain: chainNoun })
        : translateIn(loc, 'meta.desc.fallback');
    case 'tx':
      return segments[3]
        ? translateIn(loc, 'meta.desc.tx', {
            hash: shortHash(segments[3]),
            chain: chainNoun,
          })
        : translateIn(loc, 'meta.desc.fallback');
    case 'address':
      return segments[3]
        ? translateIn(loc, 'meta.desc.address', {
            hash: shortHash(segments[3]),
            chain: chainNoun,
          })
        : translateIn(loc, 'meta.desc.fallback');
    case 'token':
      return segments[3]
        ? translateIn(loc, 'meta.desc.token', {
            hash: shortHash(segments[3]),
            chain: chainNoun,
          })
        : translateIn(loc, 'meta.desc.fallback');
    case 'contract':
      return segments[3]
        ? translateIn(loc, 'meta.desc.contract', {
            hash: shortHash(segments[3]),
            chain: chainNoun,
          })
        : translateIn(loc, 'meta.desc.fallback');
    default:
      return translateIn(loc, 'meta.desc.fallback');
  }
}

export function isDerivableMetaPath(pathname: string, search: string): boolean {
  return (
    deriveDocumentTitle(pathname, search) !== FALLBACK_TITLE ||
    deriveMetaDescription(pathname, search) !== translateIn('en', 'meta.desc.fallback')
  );
}
