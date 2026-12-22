import { bannerStyle, bannerMessageStyle, bannerDismissStyle } from './bannerStyles';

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
  return (
    <div className={bannerStyle} role="status" aria-live="polite">
      <span className={bannerMessageStyle}>
        Configured backend {configured} is unreachable — using {using} instead. Indexed data
        (contracts, events) may differ between backends.
      </span>
      <button type="button" className={bannerDismissStyle} aria-label="Dismiss" onClick={onDismiss}>
        ×
      </button>
    </div>
  );
}
