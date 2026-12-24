import { monoStyle } from '@/components/ui/DataTable';

import { t, useLocale } from '@/i18n';

import type { SignatureOutcome } from '@/services/signatures';

import { moreCandidatesStyle, sourceChipStyle } from './styles';

export function ResolvedSignatureName({ outcome }: { outcome: SignatureOutcome | undefined }) {
  useLocale();
  if (outcome === undefined || !('signatures' in outcome) || outcome.signatures.length === 0) {
    return null;
  }
  const [first, ...rest] = outcome.signatures;
  return (
    <>
      <span className={monoStyle}>{first}</span>
      {rest.length > 0 && (
        <span className={moreCandidatesStyle}>
          {t('txCards.sig.moreCandidates', { count: rest.length })}
        </span>
      )}
      <span className={sourceChipStyle}>openchain</span>
    </>
  );
}
