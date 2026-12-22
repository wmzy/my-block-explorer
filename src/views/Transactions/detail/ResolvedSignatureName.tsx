import { monoStyle } from '@/components/ui/DataTable';

import type { SignatureOutcome } from '@/services/signatures';

import { moreCandidatesStyle, sourceChipStyle } from './styles';

export function ResolvedSignatureName({ outcome }: { outcome: SignatureOutcome | undefined }) {
  if (outcome === undefined || !('signatures' in outcome) || outcome.signatures.length === 0) {
    return null;
  }
  const [first, ...rest] = outcome.signatures;
  return (
    <>
      <span className={monoStyle}>{first}</span>
      {rest.length > 0 && <span className={moreCandidatesStyle}>{`(+${rest.length} more)`}</span>}
      <span className={sourceChipStyle}>openchain</span>
    </>
  );
}
