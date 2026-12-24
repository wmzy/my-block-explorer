import { bannerStyle, bannerMessageStyle, bannerDismissStyle } from './bannerStyles';
import { t, useLocale } from '@/i18n';

type SwitchedBackendBannerProps = {
  configured: string;
  using: string;
  onDismiss: () => void;
};

export function SwitchedBackendBanner({
  configured,
  using,
  onDismiss,
}: SwitchedBackendBannerProps) {
  useLocale();
  return (
    <div className={bannerStyle} role="status" aria-live="polite">
      <span className={bannerMessageStyle}>
        {t('shell.switchedBanner.message', { configured, using })}
      </span>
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
