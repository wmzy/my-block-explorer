import { useState } from 'react';
import { css, cx } from '@linaria/core';
import { post, del } from '@/util/http';
import { describeSubmitError } from './verifyShared';
import { t, useLocale } from '@/i18n';
import { richMessage } from '@/i18n/rich';
import {
  noticeBoxError,
  noticeBoxOk,
  secondaryActionButton,
  verifyActionsRow,
  verifyFeedbackDanger,
  verifyFeedbackOk,
  verifySubmitLayout,
} from './styles';

type AbiParseResult = { ok: true } | { ok: false; reason: string };

const parseAbiFeedback = (raw: string): AbiParseResult => {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: false, reason: t('contractVerify.manual.abiRequired') };
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) {
      return {
        ok: false,
        reason: t('contractVerify.manual.abiNotArray'),
      };
    }
    if (parsed.length === 0) {
      return { ok: false, reason: t('contractVerify.manual.abiEmpty') };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: t('contractVerify.manual.abiInvalidJson') };
  }
};

type ManualVerifyResponse = {
  verified?: boolean;
  verificationSource?: string;
};

type ManualDeleteResponse = {
  success?: boolean;
};

const describeManualSubmitError = (error: unknown, action: 'save' | 'remove'): string =>
  describeSubmitError(error, {
    fallback: t('contractVerify.manual.requestFailed'),
    statusText: apiError =>
      apiError.status === 404 && action === 'remove'
        ? t('contractVerify.manual.markNotFound')
        : null,
  });

const panelStyles = css`
  margin-bottom: 20px;
`;

const introStyles = css`
  margin: 0 0 12px 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--haze-color-warning);
`;

const fieldLabelStyles = css`
  display: block;
  font-size: 12px;
  font-weight: 600;
  margin: 10px 0 4px 0;
`;

const abiInputStyles = css`
  width: 100%;
  box-sizing: border-box;
  min-height: 120px;
  font-family: monospace;
  font-size: 12px;
  padding: 8px;
  border-radius: 6px;
  border: 1px solid var(--haze-color-border);
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  resize: vertical;
`;

const nameInputStyles = css`
  width: 100%;
  box-sizing: border-box;
  font-size: 13px;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid var(--haze-color-border);
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
`;

const sourceInputStyles = css`
  width: 100%;
  box-sizing: border-box;
  min-height: 80px;
  font-family: monospace;
  font-size: 12px;
  padding: 8px;
  border-radius: 6px;
  border: 1px solid var(--haze-color-border);
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  resize: vertical;
`;

const removeDangerStyles = css`
  background: var(--haze-color-danger-subtle);
  border: 1px solid color-mix(in srgb, var(--haze-color-danger) 25%, transparent);
  color: var(--haze-color-danger);
  font-weight: 500;

  &:hover:not(:disabled) {
    background: color-mix(in srgb, var(--haze-color-danger) 15%, transparent);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
`;

const resultNoticeStyles = css`
  margin-top: 14px;
  font-size: 14px;
`;

const resultErrorStyles = css`
  margin-top: 14px;
  font-size: 14px;
`;

const markedStateStyles = css`
  margin: 0 0 4px 0;
  font-size: 14px;
`;

export function ManualVerifyPanel({
  chainId,
  address,
  marked,
  onChanged,
}: {
  chainId: number;
  address: string;
  marked: boolean;
  onChanged: () => void;
}) {
  useLocale();
  const [abiText, setAbiText] = useState('');
  const [nameText, setNameText] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const abiFeedback = parseAbiFeedback(abiText);
  const canSubmit = abiFeedback.ok && !submitting && !removing && address !== '';

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setNotice(null);
    setError(null);
    try {
      const response = await post<ManualVerifyResponse>(
        `/api/chains/${chainId}/contracts/${address}/verify/manual`,
        {
          abi: abiText.trim(),
          ...(sourceText.trim() !== '' ? { sourceCode: sourceText } : {}),
          ...(nameText.trim() !== '' ? { name: nameText.trim() } : {}),
        },
      );
      if (response.verified === true && response.verificationSource === 'manual') {
        setNotice(t('contractVerify.manual.savedNotice'));
        onChanged();
      } else {
        setError(t('contractVerify.manual.notConfirmed'));
        onChanged();
      }
    } catch (err) {
      setError(describeManualSubmitError(err, 'save'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async () => {
    if (removing) return;
    setRemoving(true);
    setNotice(null);
    setError(null);
    try {
      await del<ManualDeleteResponse>(`/api/chains/${chainId}/contracts/${address}/verify/manual`);
      setNotice(t('contractVerify.manual.removedNotice'));
      onChanged();
    } catch (err) {
      setError(describeManualSubmitError(err, 'remove'));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className={panelStyles}>
      {marked ? (
        <>
          <p className={introStyles}>
            {richMessage('contractVerify.manual.markedIntro', {
              mark: <strong>{t('contractVerify.manual.markPhrase')}</strong>,
              notCrypto: <strong>{t('contractVerify.manual.notCryptographic')}</strong>,
            })}
          </p>
          <p className={markedStateStyles}>{t('contractVerify.manual.supersededNote')}</p>
          <div className={verifyActionsRow}>
            <button
              type="button"
              className={cx(verifySubmitLayout, removeDangerStyles)}
              disabled={removing}
              onClick={() => void handleRemove()}
            >
              {removing ? t('contractVerify.manual.removing') : t('contractVerify.manual.remove')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className={introStyles}>
            {richMessage('contractVerify.manual.unmarkedIntro', {
              trusted: <strong>{t('contractVerify.manual.trustedLocally')}</strong>,
              notCrypto: <strong>{t('contractVerify.manual.notCryptographic')}</strong>,
            })}
          </p>
          <label className={fieldLabelStyles} htmlFor="manual-verify-abi">
            {t('contractVerify.manual.abiLabel')}
          </label>
          <textarea
            id="manual-verify-abi"
            className={abiInputStyles}
            value={abiText}
            placeholder='[{"type":"function","name":"...","inputs":[],"outputs":[]}]'
            spellCheck={false}
            onChange={e => {
              setAbiText(e.target.value);
              setNotice(null);
              setError(null);
            }}
          />
          {abiText.trim() !== '' &&
            (abiFeedback.ok ? (
              <p className={verifyFeedbackOk}>{t('contractVerify.manual.abiOk')}</p>
            ) : (
              <p className={verifyFeedbackDanger}>{abiFeedback.reason}</p>
            ))}
          <label className={fieldLabelStyles} htmlFor="manual-verify-name">
            {t('contractVerify.manual.nameLabel')}
          </label>
          <input
            id="manual-verify-name"
            className={nameInputStyles}
            type="text"
            value={nameText}
            placeholder="MyContract"
            onChange={e => setNameText(e.target.value)}
          />
          <label className={fieldLabelStyles} htmlFor="manual-verify-source">
            {t('contractVerify.manual.sourceLabel')}
          </label>
          <textarea
            id="manual-verify-source"
            className={sourceInputStyles}
            value={sourceText}
            placeholder="contract MyContract { ... }"
            spellCheck={false}
            onChange={e => setSourceText(e.target.value)}
          />
          <div className={verifyActionsRow}>
            <button
              type="button"
              className={cx(secondaryActionButton, verifySubmitLayout)}
              disabled={!canSubmit}
              onClick={() => void handleSubmit()}
            >
              {submitting ? t('contractVerify.manual.saving') : t('contractVerify.manual.submit')}
            </button>
          </div>
        </>
      )}
      {notice && (
        <div role="status" className={cx(noticeBoxOk, resultNoticeStyles)}>
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className={cx(noticeBoxError, resultErrorStyles)}>
          {error}
        </div>
      )}
    </div>
  );
}
