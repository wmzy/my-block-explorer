import { css } from '@linaria/core';

export const skeletonBase = css`
  display: inline-block;
  background: var(--haze-color-border);
  border-radius: var(--haze-radius-sm, 4px);
  animation: home-skeleton-pulse 1.4s ease-in-out infinite;

  @keyframes home-skeleton-pulse {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.4;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`;

export const shimmerPulse = css`
  animation: nft-shimmer-pulse 1.4s ease-in-out infinite;

  @keyframes nft-shimmer-pulse {
    0%,
    100% {
      opacity: 1;
    }

    50% {
      opacity: 0.35;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`;

export const chartSkeletonShape = css`
  display: block;
  width: 100%;
  background: var(--haze-color-border);
  border-radius: var(--haze-radius-sm, 4px);
`;

export const shimmerSweep = css`
  background: linear-gradient(
    90deg,
    var(--haze-color-bg-subtle) 25%,
    var(--haze-color-bg-muted) 50%,
    var(--haze-color-bg-subtle) 75%
  );
  background-size: 200% 100%;
  animation: skeleton-sweep 1.2s ease-in-out infinite;

  @keyframes skeleton-sweep {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`;
