import { css } from '@linaria/core';

export const headerRow = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: var(--haze-space-4);

  @media (max-width: 768px) {
    flex-wrap: wrap;
    gap: var(--haze-space-2);
  }
`;

export const coverageBadgeRow = css`
  margin: 0 0 var(--haze-space-4);
`;

export const addressHeaderStyle = css`
  & h1 {
    overflow-wrap: anywhere;
  }
`;

export const ensHeaderRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
  word-break: break-all;
  margin: calc(-1 * var(--haze-space-4)) 0 var(--haze-space-5);
`;

export const addressTitleRow = css`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--haze-space-3);
`;

export const addressTitleGroup = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  min-width: 0;
  flex: 1 1 auto;

  & > :last-child {
    flex: 1 1 auto;
    min-width: 0;
  }
`;

export const phishingWarning = css`
  margin: 0 0 var(--haze-space-4);
`;

export const tokenBadgeStyle = css`
  @media (max-width: 768px) {
    & > span {
      white-space: normal;
    }
  }
`;
