import { useState } from 'react';
import { css, cx } from '@linaria/core';
import { post } from '@/util/http';
import { formatFileSize } from '@/util/format';
import { describeSubmitError, type PanelResult } from './verifyShared';
import { t, useLocale } from '@/i18n';
import {
  noticeBoxError,
  noticeBoxOk,
  noticeBoxWarn,
  primaryActionButton,
  verifyActionsRow,
  verifySubmitLayout,
} from './styles';

const MAX_FILES = 50;
const MAX_TOTAL_BYTES = 2 * 1024 * 1024;

type PickedFile = { name: string; content: string; bytes: number };

type VerifyResponse = {
  verified?: boolean;
  status?: string;
  kind?: string;
  message?: string;
};

const panelStyles = css`
  margin-bottom: 20px;
`;

const introStyles = css`
  margin: 0 0 12px 0;
  font-size: 14px;
  color: var(--haze-color-text-muted);
`;

const fileRowStyles = css`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
`;

const fileInputStyles = css`
  font-size: 13px;
  max-width: 100%;
`;

const chipsStyles = css`
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 12px 0;
`;

const chipStyles = css`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 10px;
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: 4px;
  font-size: 13px;
  font-family:
    'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace;
  color: var(--haze-color-text);
  width: fit-content;
`;

const chipNameStyles = css`
  word-break: break-all;
`;

const chipRemoveStyles = css`
  border: none;
  background: none;
  padding: 0 2px;
  color: var(--haze-color-text-muted);
  font-size: 15px;
  line-height: 1;
  cursor: pointer;

  &:hover {
    color: var(--haze-color-danger);
  }
`;

const hintStyles = css`
  margin: 8px 0 0 0;
  font-size: 13px;
  color: var(--haze-color-warning);
`;

const resultVerifiedStyles = css`
  margin-top: 14px;
  font-size: 14px;
`;

const resultNoticeStyles = css`
  margin-top: 14px;
  font-size: 14px;
`;

const resultErrorStyles = css`
  margin-top: 14px;
  font-size: 14px;
`;

export function SourcifyVerifyPanel({
  chainId,
  address,
  onVerified,
}: {
  chainId: number;
  address: string;
  onVerified: () => void;
}) {
  useLocale();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [reading, setReading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<PanelResult | null>(null);

  const hasMetadata = files.some(file => file.name === 'metadata.json');
  const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);
  const tooMany = files.length > MAX_FILES;
  const tooBig = totalBytes > MAX_TOTAL_BYTES;
  const canSubmit = hasMetadata && !tooMany && !tooBig && !reading && !submitting && address !== '';

  const handleFilesPicked = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setResult(null);
    setReading(true);
    try {
      const picked = new Map<string, PickedFile>();
      for (const file of Array.from(fileList)) {
        picked.set(file.name, {
          name: file.name,
          content: await file.text(),
          bytes: file.size,
        });
      }
      setFiles(prev => {
        const merged = new Map(prev.map(file => [file.name, file]));
        for (const file of picked.values()) merged.set(file.name, file);
        return [...merged.values()];
      });
    } finally {
      setReading(false);
    }
  };

  const removeFile = (name: string) => {
    setResult(null);
    setFiles(prev => prev.filter(file => file.name !== name));
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setResult(null);
    try {
      const payload: Record<string, string> = {};
      for (const file of files) payload[file.name] = file.content;
      const response = await post<VerifyResponse>(
        `/api/chains/${chainId}/contracts/${address}/verify`,
        { files: payload },
      );
      if (response.verified === true) {
        setResult({ kind: 'verified', status: response.status ?? 'unknown' });
        onVerified();
      } else if (response.kind === 'unsupported_chain') {
        setResult({
          kind: 'notice',
          text: t('contractVerify.sourcify.unsupportedChain', {
            message: response.message ?? t('contractVerify.sourcify.chainNotSupported'),
          }),
        });
      } else {
        setResult({
          kind: 'error',
          text: response.message ?? t('contractVerify.sourcify.refused'),
        });
      }
    } catch (error) {
      setResult({
        kind: 'error',
        text: describeSubmitError(error, {
          fallback: t('contractVerify.requestFailed'),
          statusText: apiError =>
            apiError.status === 502
              ? t('contractVerify.tryAgainSoon', { message: apiError.message })
              : null,
        }),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={panelStyles}>
      <p className={introStyles}>{t('contractVerify.sourcify.intro')}</p>
      <div className={fileRowStyles}>
        <input
          className={fileInputStyles}
          type="file"
          multiple
          accept=".json,.sol"
          aria-label={t('contractVerify.sourcify.filesAria')}
          onChange={e => {
            void handleFilesPicked(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
      {files.length > 0 && (
        <div className={chipsStyles}>
          {files.map(file => (
            <span key={file.name} className={chipStyles} data-testid="verify-file-chip">
              <span className={chipNameStyles}>{file.name}</span>
              <span>({formatFileSize(file.bytes)})</span>
              <button
                type="button"
                className={chipRemoveStyles}
                aria-label={t('contractVerify.removeFileAria', { name: file.name })}
                onClick={() => removeFile(file.name)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      {reading && <p className={hintStyles}>{t('contractVerify.sourcify.readingFiles')}</p>}
      {files.length > 0 && !hasMetadata && (
        <p className={hintStyles}>{t('contractVerify.sourcify.metadataRequired')}</p>
      )}
      {tooMany && (
        <p className={hintStyles}>{t('contractVerify.sourcify.tooMany', { max: MAX_FILES })}</p>
      )}
      {tooBig && (
        <p className={hintStyles}>
          {t('contractVerify.sourcify.tooBig', { total: formatFileSize(totalBytes) })}
        </p>
      )}
      <div className={verifyActionsRow}>
        <button
          type="button"
          className={cx(primaryActionButton, verifySubmitLayout)}
          disabled={!canSubmit}
          onClick={() => void handleSubmit()}
        >
          {submitting
            ? t('contractVerify.sourcify.submitting')
            : t('contractVerify.sourcify.submit')}
        </button>
      </div>
      {result?.kind === 'verified' && (
        <div role="status" className={cx(noticeBoxOk, resultVerifiedStyles)} data-testid="verify-result">
          {t('contractVerify.sourcify.verified', { status: result.status })}
        </div>
      )}
      {result?.kind === 'notice' && (
        <div role="status" className={cx(noticeBoxWarn, resultNoticeStyles)} data-testid="verify-result">
          {result.text}
        </div>
      )}
      {result?.kind === 'error' && (
        <div role="alert" className={cx(noticeBoxError, resultErrorStyles)} data-testid="verify-result">
          {result.text}
        </div>
      )}
    </div>
  );
}
