import { useContext } from 'react';
import { cx } from '@linaria/core';
import { ServiceDiscoveryContext } from '@/hooks/ServiceDiscoveryContext';
import { monoStyle } from '@/components/ui/DataTable';
import { versionChip } from './styles/controls';

export function BackendVersionChip() {
  const discovery = useContext(ServiceDiscoveryContext);
  const serviceInfo = discovery?.serviceInfo;
  const version = serviceInfo?.version;

  const title = serviceInfo
    ? `Backend ${serviceInfo.url}${version ? ` (v${version})` : ' - version unknown'}`
    : 'Backend offline - version unknown';

  return (
    <span className={cx(monoStyle, versionChip)} title={title}>
      v{version ?? '?'}
    </span>
  );
}
