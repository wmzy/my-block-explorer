import { useContext } from 'react';
import { cx } from '@linaria/core';
import { ServiceDiscoveryContext } from '@/hooks/ServiceDiscoveryContext';
import { monoStyle } from '@/components/ui/DataTable';
import { versionChip } from './styles/controls';

// Backend version chip, fed by the discovery layer's cached /api/health
// probe (ServiceInfo.version — no extra request, never blocks rendering).
// The context is read null-tolerantly instead of through the throwing
// useServiceDiscovery hook on purpose: the chip is a leaf informational
// element, and an absent provider (view tests render the topbar bare)
// simply means 'no discovery info', which is exactly the honest 'v?'
// state — not a crash. The title carries the base URL when a backend is
// known and says so plainly when it is not.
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
