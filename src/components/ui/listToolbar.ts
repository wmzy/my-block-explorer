import { css } from '@linaria/core';

export const listToolbar = css`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--haze-space-4);
  margin-bottom: var(--haze-space-4);
  flex-wrap: wrap;
`;

export const toolbarActions = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);

  @media (max-width: 768px) {
    flex-wrap: wrap;
  }
`;

export const filterBox = css`
  width: 280px;
  max-width: 100%;

  @media (max-width: 768px) {
    width: 100%;
  }
`;

export const sourceNote = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
  margin-bottom: var(--haze-space-3);
`;
