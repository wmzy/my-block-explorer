import { useState, useEffect, useCallback, useRef } from 'react';
import { css, cx } from '@linaria/core';
import { toast } from 'haze-ui';
import { get, post } from '@/util/http';
import { ApiError } from '@/util/apiError';
import { useClickOutside } from '@/util/useClickOutside';
import { t, useLocale } from '@/i18n';

type DetectedIde = {
  id: string;
  displayName: string;
};

const buttonStyles = css`
  padding: 6px 12px;
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  border: 1px solid var(--haze-color-border);
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
  display: flex;
  align-items: center;
  gap: 6px;
  transition: all 0.15s;
  font-family: inherit;
  white-space: nowrap;
`;

const openedStyles = css`
  color: var(--haze-color-success);
  border-color: var(--haze-color-success);
  background: var(--haze-color-success-subtle);
`;

const dropdownWrapStyles = css`
  position: relative;
`;

const dropdownMenuStyles = css`
  position: absolute;
  top: 100%;
  left: 0;
  margin-top: 4px;
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: 6px;
  box-shadow: var(--haze-shadow-lg);
  min-width: 140px;
  z-index: 10;
  overflow: hidden;
`;

const dropdownItemStyles = css`
  display: block;
  width: 100%;
  padding: 8px 12px;
  font-size: 13px;
  color: var(--haze-color-text);
  background: none;
  border: none;
  border-bottom: 1px solid var(--haze-color-border);
  cursor: pointer;
  text-align: left;
  font-family: inherit;

  &:hover {
    background: var(--haze-color-bg-muted);
  }
`;

export function OpenInIdeButton({ chainId, address }: { chainId: number; address: string }) {
  useLocale();
  const [detectedIdes, setDetectedIdes] = useState<DetectedIde[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [opening, setOpening] = useState(false);
  const [opened, setOpened] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    get<{ ides?: DetectedIde[] }>(`/api/chains/${chainId}/contracts/${address}/ides`)
      .then(data => {
        if (!cancelled) setDetectedIdes(data.ides ?? []);
      })
      .catch(() => {
        if (!cancelled) setDetectedIdes([]);
      });
    return () => {
      cancelled = true;
    };
  }, [chainId, address]);

  useClickOutside(dropdownRef, () => setDropdownOpen(false), { enabled: dropdownOpen });

  const handleOpen = useCallback(
    async (ideId: string) => {
      setDropdownOpen(false);
      setOpening(true);
      setOpened(false);

      try {
        await post(`/api/chains/${chainId}/contracts/${address}/open-in-ide`, { ide: ideId });
        setOpened(true);
        setTimeout(() => setOpened(false), 2000);
      } catch (error) {
        if (error instanceof ApiError && error.status === 403) {
          toast.danger(t('contract.ide.adminTokenRequired'));
        } else {
          toast.danger(
            error instanceof Error && error.message
              ? t('contract.ide.failedWithMessage', { message: error.message })
              : t('contract.ide.failed'),
          );
        }
      } finally {
        setOpening(false);
      }
    },
    [chainId, address],
  );

  if (detectedIdes.length === 0) {
    return null;
  }

  if (detectedIdes.length === 1) {
    return (
      <button
        className={cx(buttonStyles, opened && openedStyles)}
        onClick={() => handleOpen(detectedIdes[0].id)}
        disabled={opening}
      >
        {opening
          ? t('contract.ide.opening')
          : opened
            ? t('contract.ide.opened')
            : t('contract.ide.openIn', { ide: detectedIdes[0].displayName })}
      </button>
    );
  }

  return (
    <div ref={dropdownRef} className={dropdownWrapStyles}>
      <button
        className={cx(buttonStyles, opened && openedStyles)}
        onClick={() => setDropdownOpen(prev => !prev)}
        disabled={opening}
      >
        {opening
          ? t('contract.ide.opening')
          : opened
            ? t('contract.ide.opened')
            : t('contract.ide.openInMenu')}
      </button>
      {dropdownOpen && (
        <div className={dropdownMenuStyles}>
          {detectedIdes.map(ide => (
            <button
              key={ide.id}
              className={dropdownItemStyles}
              onClick={() => handleOpen(ide.id)}
            >
              {ide.displayName}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
