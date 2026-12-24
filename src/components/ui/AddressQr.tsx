import { useEffect } from 'react';
import { useState } from 'react';
import { css } from '@linaria/core';
import { Dialog } from 'haze-ui';
import { useControl } from 'react-use-control';
import { toastCopy } from '@/util/clipboard';
import { Button } from '@/components/ui/Button';
import { checksummedAddressOrNull } from '@/util/addressValidity';
import { errorMessage } from '@/util/errorHandler';
import { t, useLocale } from '@/i18n';

const qrButton = css`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.25rem;
  height: 2.25rem;
  flex-shrink: 0;
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
  background: var(--haze-color-bg-subtle);
  color: var(--haze-color-text-muted);
  cursor: pointer;
  transition: all 0.15s;

  &:hover {
    background: var(--haze-color-bg-muted);
    color: var(--haze-color-text);
  }
`;

const dialogStyle = css`
  width: min(360px, 90vw);
`;

const qrPlate = css`
  display: flex;
  justify-content: center;
  padding: var(--haze-space-3);
  background: #ffffff;
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-lg);
`;

const qrAddress = css`
  margin: var(--haze-space-3) 0 0;
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  overflow-wrap: anywhere;
  text-align: center;
`;

const qrActions = css`
  display: flex;
  justify-content: center;
  margin-top: var(--haze-space-3);
`;

const qrError = css`
  margin: var(--haze-space-4) 0;
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
  text-align: center;
`;

function QrIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      <rect x="1" y="1" width="5" height="5" rx="0.5" />
      <rect x="10" y="1" width="5" height="5" rx="0.5" />
      <rect x="1" y="10" width="5" height="5" rx="0.5" />
      <path d="M10 10h1.6v1.6H10zM13.4 10H15M10 13.4h1.6M13.4 13.4H15v1.6h-1.6z" />
    </svg>
  );
}

export function AddressQr({ address }: { address: string }) {
  useLocale();
  const [open, setOpen, openControl] = useControl(false);
  const [svg, setSvg] = useState<string | null>(null);
  const [errorReason, setErrorReason] = useState<string | null>(null);

  const payload = checksummedAddressOrNull(address);

  useEffect(() => {
    if (!open || payload === null) return;
    let cancelled = false;
    setSvg(null);
    setErrorReason(null);
    void (async () => {
      try {
        const { default: QRCode } = await import('qrcode');
        const markup = await QRCode.toString(payload, { type: 'svg', margin: 2, width: 232 });
        if (!cancelled) setSvg(markup);
      } catch (err) {
        if (!cancelled) {
          setErrorReason(errorMessage(err, ''));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, payload]);

  if (payload === null) return null;

  const copyAddress = () =>
    toastCopy(payload, {
      copied: t('ui.qr.copied'),
      failed: t('ui.qr.copyFailed'),
      copiedKind: 'info',
    });

  return (
    <>
      <button
        type="button"
        className={qrButton}
        onClick={() => setOpen(true)}
        aria-label={t('ui.qr.showAria')}
        title={t('ui.qr.showAria')}
        data-testid="address-qr-button"
      >
        <QrIcon />
      </button>
      <Dialog
        open={openControl}
        onClose={() => setOpen(false)}
        title={t('ui.qr.dialogTitle')}
        className={dialogStyle}
      >
        <div className={qrPlate} data-testid="address-qr-plate">
          {svg !== null && (
            <div
              role="img"
              aria-label={t('ui.qr.imageAria', { payload })}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          )}
        </div>
        {errorReason !== null && (
          <p className={qrError} data-testid="address-qr-error" role="alert">
            {t('ui.qr.error', {
              reason: errorReason === '' ? t('ui.qr.unknownError') : errorReason,
            })}
          </p>
        )}
        <p className={qrAddress} data-testid="address-qr-payload">
          {payload}
        </p>
        <div className={qrActions}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void copyAddress()}
            data-testid="address-qr-copy"
          >
            {t('ui.qr.copyAddress')}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
