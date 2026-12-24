import { t } from '@/i18n';
import type { MessageKey } from '@/i18n/catalog/en';

// Backend reason codes → catalog keys. Unknown codes stay data (dashes spaced).
const REASON_KEYS: Record<string, MessageKey> = {
  'block-lookup-failed': 'search.degraded.reason.blockLookup',
  'transaction-lookup-failed': 'search.degraded.reason.transactionLookup',
  'address-lookup-failed': 'search.degraded.reason.addressLookup',
  'search-failed': 'search.degraded.reason.searchItself',
};

const humanizeReason = (reason: string): string => {
  const key = REASON_KEYS[reason];
  return key === undefined ? reason.replaceAll('-', ' ') : t(key);
};

export function degradedSearchMessage(reasons: string[] | null | undefined): string {
  const parts = (reasons ?? []).map(humanizeReason);
  if (parts.length === 0) return t('search.degraded.message');
  const reasonsText = parts.reduce((first, second) =>
    t('search.degraded.reasonJoin', { first, second }),
  );
  return t('search.degraded.messageWithReasons', { reasons: reasonsText });
}
