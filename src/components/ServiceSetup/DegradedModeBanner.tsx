import { bannerStyle, bannerMessageStyle, bannerDismissStyle } from './bannerStyles';
import { Button } from '@/components/ui/Button';
import { t, useLocale } from '@/i18n';

type DegradedModeBannerProps = {
  onOpenSetup: () => void;
  onDismiss: () => void;
};

export function DegradedModeBanner({ onOpenSetup, onDismiss }: DegradedModeBannerProps) {
  useLocale();
  return (
    <div className={bannerStyle} role="status" aria-live="polite">
      <span className={bannerMessageStyle}>{t('shell.degradedBanner.message')}</span>
      <Button variant="secondary" size="sm" onClick={onOpenSetup}>
        {t('shell.degradedBanner.openSetup')}
      </Button>
      <button
        type="button"
        className={bannerDismissStyle}
        aria-label={t('chainReset.dismiss')}
        onClick={onDismiss}
      >
        ×
      </button>
    </div>
  );
}
