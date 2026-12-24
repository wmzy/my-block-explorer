import { Badge } from '@/components/ui/Badge';
import { t, useLocale } from '@/i18n';

export function TxStatusBadge({
  status,
  hasBlock,
}: {
  status: number | null | undefined;
  hasBlock: boolean;
}) {
  useLocale();
  if (status === 1) {
    return (
      <Badge variant="success" size="sm">
        {t('ui.txStatus.success')}
      </Badge>
    );
  }
  if (status === 0) {
    return (
      <Badge variant="error" size="sm">
        {t('ui.txStatus.failed')}
      </Badge>
    );
  }
  return (
    <Badge variant="default" size="sm">
      {hasBlock ? t('ui.txStatus.unknown') : t('ui.txStatus.pending')}
    </Badge>
  );
}
