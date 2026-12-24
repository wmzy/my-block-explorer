import { useState } from 'react';
import { css } from '@linaria/core';
import { Input, Button } from 'haze-ui';
import { useControl } from 'react-use-control';
import { addCustomChain } from '@/services/customChains';
import { ApiError } from '@/util/apiError';
import type { CustomChain } from '@/config/customChains';
import { t, useLocale } from '@/i18n';

const form = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-2);
`;

const urlInput = css`
  input {
    font-family: var(--haze-font-mono);
  }
`;

const optionalsRow = css`
  display: grid;
  grid-template-columns: 1fr 96px 96px;
  gap: var(--haze-space-2);

  @media (max-width: 640px) {
    grid-template-columns: 1fr;
  }
`;

const actionsRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
`;

const expectedHint = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const feedback = css`
  font-size: var(--haze-text-xs);
  padding: var(--haze-space-2) var(--haze-space-3);
  border-radius: var(--haze-radius-md);
  border: 1px solid var(--haze-color-danger);
  background: color-mix(in srgb, var(--haze-color-danger) 8%, transparent);
  color: var(--haze-color-danger);
  overflow-wrap: anywhere;
`;

export function AddCustomChainForm({
  onAdded,
  expectedChainId,
}: {
  onAdded: (chain: CustomChain) => void;
  expectedChainId?: number;
}) {
  useLocale();
  const [rpcUrl, , rpcUrlControl] = useControl('');
  const [name, , nameControl] = useControl('');
  const [symbol, , symbolControl] = useControl('');
  const [decimals, , decimalsControl] = useControl('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const trimmedUrl = rpcUrl.trim();
    if (trimmedUrl === '') {
      setError(t('shell.addChain.error.rpcUrlRequired'));
      return;
    }

    const decimalsTrimmed = decimals.trim();
    const decimalsValue = decimalsTrimmed === '' ? undefined : Number(decimalsTrimmed);
    if (decimalsValue !== undefined && !Number.isInteger(decimalsValue)) {
      setError(t('shell.addChain.error.decimalsWhole'));
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const chain = await addCustomChain({
        rpcUrl: trimmedUrl,
        name: name.trim() === '' ? undefined : name.trim(),
        symbol: symbol.trim() === '' ? undefined : symbol.trim(),
        decimals: decimalsValue,
      });
      onAdded(chain);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        setError(t('shell.addChain.error.adminToken'));
      } else if (e instanceof ApiError) {
        setError(e.message);
      } else {
        setError(t('shell.addChain.error.failed'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      className={form}
      onSubmit={e => {
        e.preventDefault();
        void submit();
      }}
    >
      <Input
        className={urlInput}
        placeholder={t('shell.addChain.rpcUrlPlaceholder')}
        value={rpcUrlControl}
        aria-label={t('shell.addChain.rpcUrlLabel')}
        disabled={submitting}
      />
      <div className={optionalsRow}>
        <Input
          placeholder={t('shell.addChain.namePlaceholder')}
          value={nameControl}
          aria-label={t('shell.addChain.nameLabel')}
          disabled={submitting}
        />
        <Input
          placeholder={t('shell.addChain.symbolPlaceholder')}
          value={symbolControl}
          aria-label={t('shell.addChain.symbolLabel')}
          disabled={submitting}
        />
        <Input
          placeholder={t('shell.addChain.decimalsPlaceholder')}
          value={decimalsControl}
          aria-label={t('shell.addChain.decimalsLabel')}
          inputMode="numeric"
          disabled={submitting}
        />
      </div>
      <div className={actionsRow}>
        <Button
          variant="solid"
          size="md"
          onClick={e => {
            e.preventDefault();
            void submit();
          }}
          disabled={submitting}
        >
          {submitting ? t('shell.addChain.probing') : t('shell.addChain.submit')}
        </Button>
        {expectedChainId !== undefined && (
          <span className={expectedHint}>
            {t('shell.addChain.expectedHint', { id: expectedChainId })}
          </span>
        )}
      </div>
      {error !== null && (
        <div className={feedback} role="alert">
          {error}
        </div>
      )}
    </form>
  );
}
