import { useContext } from 'react';
import { cx } from '@linaria/core';
import { ServiceDiscoveryContext } from '@/hooks/ServiceDiscoveryContext';
import { monoStyle } from '@/components/ui/DataTable';
import { t, useLocale } from '@/i18n';
import { versionChip } from './styles/controls';

export function BackendVersionChip() {
  useLocale();
  const discovery = useContext(ServiceDiscoveryContext);
  const serviceInfo = discovery?.serviceInfo;
  const version = serviceInfo?.version;

  const title = serviceInfo
    ? version
      ? t('shell.backendChip.withVersion', { url: serviceInfo.url, version })
      : t('shell.backendChip.versionUnknown', { url: serviceInfo.url })
    : t('shell.backendChip.offline');

  return (
    <span className={cx(monoStyle, versionChip)} title={title}>
      v{version ?? '?'}
    </span>
  );
}
