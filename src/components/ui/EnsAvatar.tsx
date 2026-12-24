import { useState } from 'react';
import { css } from '@linaria/core';
import { useEnsAvatar } from '@/services/ens';

export const ENS_AVATAR_SIZE = 48;

const ensAvatarStyle = css`
  flex-shrink: 0;
  border-radius: 999px;
  border: 1px solid var(--haze-color-border);
  object-fit: cover;
  background: var(--haze-color-bg-subtle);
`;

/** ENS avatar for a resolved ENS name; renders nothing while loading, when the name has no
 * avatar, on lookup failure, or when the image fails to load. */
export function EnsAvatar({ name }: { name: string | null | undefined }) {
  const avatar = useEnsAvatar(name);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = avatar.data;
  if (src === null || failedSrc === src) return null;
  return (
    <img
      className={ensAvatarStyle}
      src={src}
      alt=""
      width={ENS_AVATAR_SIZE}
      height={ENS_AVATAR_SIZE}
      decoding="async"
      onError={() => setFailedSrc(src)}
      data-testid="ens-avatar"
    />
  );
}
