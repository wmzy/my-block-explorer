import { useEffect } from 'react';
import { useState } from 'react';
import { css } from '@linaria/core';
import { Dialog } from 'haze-ui';
import { useControl } from 'react-use-control';
import { toastCopy } from '@/util/clipboard';
import { Button } from '@/components/ui/Button';
import { checksummedAddressOrNull } from '@/util/addressValidity';
import { errorMessage } from '@/util/errorHandler';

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
  const [open, setOpen, openControl] = useControl(false);
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const payload = checksummedAddressOrNull(address);

  useEffect(() => {
    if (!open || payload === null) return;
    let cancelled = false;
    setSvg(null);
    setError(null);
    void (async () => {
      try {
        const { default: QRCode } = await import('qrcode');
        const markup = await QRCode.toString(payload, { type: 'svg', margin: 2, width: 232 });
        if (!cancelled) setSvg(markup);
      } catch (err) {
        if (!cancelled) {
          setError(
            `The QR code could not be generated — ${errorMessage(
              err,
              'unknown error',
            )}. Copy the address below instead.`,
          );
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
      copied: 'Address copied to clipboard!',
      failed: 'Failed to copy address',
      copiedKind: 'info',
    });

  return (
    <>
      <button
        type="button"
        className={qrButton}
        onClick={() => setOpen(true)}
        aria-label="Show QR code for this address"
        title="Show QR code for this address"
        data-testid="address-qr-button"
      >
        <QrIcon />
      </button>
      <Dialog
        open={openControl}
        onClose={() => setOpen(false)}
        title="Scan to open in a wallet"
        className={dialogStyle}
      >
        <div className={qrPlate} data-testid="address-qr-plate">
          {svg !== null && (
            <div
              role="img"
              aria-label={`QR code for ${payload}`}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          )}
        </div>
        {error !== null && (
          <p className={qrError} data-testid="address-qr-error" role="alert">
            {error}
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
            Copy address
          </Button>
        </div>
      </Dialog>
    </>
  );
}
