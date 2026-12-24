import { useState } from 'react';
import { css, cx } from '@linaria/core';
import { getApiBase } from '@/util/apiBase';
import { isPackInstalled, useMetadataPacks } from '@/services/metadataPacks';

const tokenLogoStyle = css`
  flex-shrink: 0;
  object-fit: contain;
  border-radius: 999px;
`;

/** Token icon served by the backend from the installed token-logos pack. Renders nothing
 * (UI identical to no-logo) unless that pack is installed, and hides itself if the image
 * fails to load. */
export function TokenLogo({
  chainId,
  address,
  size = 18,
  className,
  testId = 'token-logo',
}: {
  chainId: number;
  address: string;
  size?: number;
  className?: string;
  testId?: string;
}) {
  const packs = useMetadataPacks();
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!isPackInstalled(packs.data, 'token-logos')) return null;
  const src = `${getApiBase()}/api/chains/${chainId}/tokens/${address}/logo`;
  if (failedSrc === src) return null;
  return (
    <img
      className={cx(tokenLogoStyle, className)}
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      style={{ width: `${size}px`, height: `${size}px` }}
      onError={() => setFailedSrc(src)}
      data-testid={testId}
    />
  );
}
