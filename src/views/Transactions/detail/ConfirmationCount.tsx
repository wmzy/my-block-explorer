import { formatNumber } from '@/util/format';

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
