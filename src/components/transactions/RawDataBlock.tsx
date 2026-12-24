import { css, cx } from '@linaria/core';
import { copyButtonBase } from '../ui/CopyButton';
import { t, useLocale } from '@/i18n';
import { toastCopy } from '@/util/clipboard';

const blockStyle = css`
  margin-top: var(--haze-space-4);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  background: var(--haze-color-bg-subtle);
  padding: var(--haze-space-3);
`;

const headerStyle = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--haze-space-3);
  margin-bottom: var(--haze-space-2);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-secondary);
`;

const copyButtonStyle = cx(
  copyButtonBase,
  css`
    font-size: var(--haze-text-xs);
  `,
);

const dataStyle = css`
  margin: 0;
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  word-break: break-all;
  white-space: pre-wrap;
`;

type RawDataBlockProps = {
  title: string;
  data: string;
};

export function RawDataBlock({ title, data }: RawDataBlockProps) {
  useLocale();
  const handleCopy = () => toastCopy(data);

  return (
    <div className={blockStyle}>
      <div className={headerStyle}>
        <span>{title}</span>
        <button type="button" className={copyButtonStyle} onClick={handleCopy}>
          {t('common.copy')}
        </button>
      </div>
      <pre className={dataStyle}>{data}</pre>
    </div>
  );
}
