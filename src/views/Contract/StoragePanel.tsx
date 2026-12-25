import { css, cx } from '@linaria/core';
import { useStorageLayout } from '@/services/contracts';
import { StorageExplorer } from '@/components/storage';
import { LoadingState } from '@/components/ui/LoadingState';
import { t, useLocale } from '@/i18n';
import { cardStyles, errorStyles, noticeBoxError, noticeBoxWarn } from './styles';
import type { ContractSource } from './types';

const inferredNoteStyles = css`
  margin-bottom: 12px;
  font-size: 12px;
`;

export function StoragePanel({
  chainId,
  address,
  contractSource,
  contractTarget,
  initialStoragePath,
  onStoragePathChange,
}: {
  chainId: number;
  address: `0x${string}`;
  contractSource: ContractSource | null;
  contractTarget: 'proxy' | 'impl';
  initialStoragePath?: string;
  onStoragePathChange?: (sv: string | undefined) => void;
}) {
  useLocale();
  const layoutAddress =
    contractTarget === 'impl' ? (contractSource?.implementationAddress ?? address) : address;
  const valueAddress = address;

  const { data: response, loading, error } = useStorageLayout(chainId, layoutAddress);
  const layout = response?.layout;
  const layoutSource = response?.source;

  if (loading) {
    return (
      <div className={cardStyles}>
        <h2>{t('contractStorage.title')}</h2>
        <LoadingState message={t('contractStorage.loading')} />
      </div>
    );
  }

  if (error || !layout) {
    return (
      <div className={cardStyles}>
        <h2>{t('contractStorage.title')}</h2>
        <div className={cx(noticeBoxError, errorStyles)}>
          {error instanceof Error ? error.message : t('contractStorage.unavailable')}
        </div>
      </div>
    );
  }

  return (
    <div className={cardStyles}>
      {layoutSource === 'evmole' && (
        <div className={cx(noticeBoxWarn, inferredNoteStyles)}>
          {t('contractStorage.inferredNote')}
        </div>
      )}
      <StorageExplorer
        chainId={chainId}
        address={valueAddress}
        layoutAddress={layoutAddress}
        layout={layout}
        initialPath={initialStoragePath}
        onPathChange={onStoragePathChange}
      />
    </div>
  );
}
