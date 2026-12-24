import { Button } from '@/components/ui/Button';
import { t, useLocale } from '@/i18n';

export function RefreshButton({
  onClick,
  fetching,
}: {
  onClick: () => void;
  fetching: boolean;
}) {
  useLocale();
  return (
    <Button variant="outline" size="sm" onClick={onClick} disabled={fetching}>
      {fetching ? t('ui.refresh.refreshing') : t('ui.refresh.action')}
    </Button>
  );
}
