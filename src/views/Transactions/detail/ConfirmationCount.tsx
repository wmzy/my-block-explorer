import { formatNumber } from '@/util/format';
import { t, useLocale } from '@/i18n';

export function ConfirmationCount({
  headNumber,
  blockNumber,
}: {
  headNumber: bigint | undefined;
  blockNumber: string;
}) {
  useLocale();
  if (headNumber === undefined) return <>…</>;
  const confirmations = headNumber - BigInt(blockNumber);
  if (confirmations < 0n) {
    return (
      <span title={t('txCards.confirmations.aboveHeadTitle')}>{t('ui.txStatus.unknown')}</span>
    );
  }
  return <>{formatNumber(confirmations)}</>;
}
