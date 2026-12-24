import { useState } from 'react';
import { cx } from '@linaria/core';
import { t, useLocale } from '@/i18n';

// NFT image with a shimmer-free placeholder: falls back to the framed glyph when the
// metadata has no image or the image fails to load.
export function NftThumb({
  src,
  alt,
  className,
  placeholderClassName,
  iconSize = 16,
  testId,
}: {
  src: string | null;
  alt: string;
  className: string;
  placeholderClassName?: string;
  iconSize?: number;
  testId?: string;
}) {
  useLocale();
  const [failed, setFailed] = useState(false);

  if (src === null || failed) {
    return (
      <span
        className={placeholderClassName === undefined ? className : cx(className, placeholderClassName)}
        title={failed ? t('ui.nftThumb.failed') : t('ui.nftThumb.noImage')}
        aria-hidden="true"
      >
        <svg width={iconSize} height={iconSize} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" stroke="currentColor" />
          <circle cx="5.5" cy="6.5" r="1.2" fill="currentColor" />
          <path
            d="M2.5 12.2 6.5 8.2l3 3 2-2 2.9 2.9"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }
  return (
    <img
      className={className}
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      data-testid={testId}
    />
  );
}
