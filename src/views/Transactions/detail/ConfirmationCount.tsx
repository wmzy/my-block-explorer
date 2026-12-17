import { formatNumber } from '@/util/format';

// The confirmation count of a mined tx against the polled head. Three
// honest outcomes only: the count itself, an explicit placeholder while the
// head is still unknown (never a fabricated 0), and Unknown when the cached
// block sits above the current head — the reorged-out case, where a
// negative count would mislead.
export function ConfirmationCount({
  headNumber,
  blockNumber,
}: {
  headNumber: bigint | undefined;
  blockNumber: string;
}) {
  if (headNumber === undefined) return <>…</>;
  const confirmations = headNumber - BigInt(blockNumber);
  if (confirmations < 0n) {
    return (
      <span title="Transaction block is above the current chain head (likely reorged out)">
        Unknown
      </span>
    );
  }
  return <>{formatNumber(confirmations)}</>;
}
