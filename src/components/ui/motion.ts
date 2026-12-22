import { css } from '@linaria/core';

export const panelEnterBase = css`
  animation: panel-enter-rise var(--panel-enter-duration, 0.3s) cubic-bezier(0.16, 1, 0.3, 1);

  @keyframes panel-enter-rise {
    from {
      opacity: 0;
      transform: translateY(var(--panel-enter-distance, 8px))
        scale(var(--panel-enter-scale, 0.96));
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`;

export const indeterminateSweepBase = css`
  position: relative;

  &::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(
      90deg,
      transparent 0%,
      var(--haze-color-text-inverse) 50%,
      transparent 100%
    );
    animation: indeterminate-sweep 2s infinite;
  }

  @keyframes indeterminate-sweep {
    0% {
      transform: translateX(-100%);
    }
    100% {
      transform: translateX(100%);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    &::after {
      animation: none;
      opacity: 0;
    }
  }
`;
