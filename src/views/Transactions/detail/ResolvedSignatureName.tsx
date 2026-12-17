import { monoStyle } from '@/components/ui/DataTable';

import type { SignatureOutcome } from '@/services/signatures';

import { moreCandidatesStyle, sourceChipStyle } from './styles';

// Human-readable name for a selector the ABI could not decode, resolved
// through the backend's openchain cache: the most popular candidate plus
// a muted "+N more" when several match, with the source chip marking the
// provenance. Unknown/unavailable outcomes render nothing — the raw
// selector display next to it is the complete fallback.
export function ResolvedSignatureName({ outcome }: { outcome: SignatureOutcome | undefined }) {
  // Only a resolved candidate list renders; unavailable, notFound (empty
  // list) and still-loading states all fall back to the raw display.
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
