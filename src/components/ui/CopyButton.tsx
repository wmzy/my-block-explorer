import type { ReactNode } from 'react';
import { css } from '@linaria/core';

import { useCopyFeedback } from '@/util/useCopyFeedback';
import { t, useLocale } from '@/i18n';

export const copyButtonBase = css`
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-sm);
  background: var(--haze-color-bg);
  padding: var(--haze-space-1) var(--haze-space-3);
  cursor: pointer;

  &:hover {
    background: var(--haze-color-bg-muted);
  }
`;

type CopyButtonProps = {
  text: string;
  label?: string;
  title?: string;
  className?: string;
  children?: ReactNode;
};

export function CopyButton({ text, label, title, className, children }: CopyButtonProps) {
  useLocale();
  const { state, copy } = useCopyFeedback();
  const idle = children ?? label ?? t('common.copy');

  return (
    <button type="button" className={className} title={title} onClick={() => void copy(text)}>
      {state === 'ok' ? t('common.copied') : state === 'fail' ? t('common.copyFailed') : idle}
    </button>
  );
}
