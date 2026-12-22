import type { ComponentProps } from 'react';
import NftHoldings from '@/views/Address/NftHoldings';
import { renderAtRoutes } from '../renderAtRoutes';

// Mounts the section the way the address page does (as an async route
// component); `getProps` is read on every render, so callers hand it their
// live mock store.
export const renderNftHoldings = (getProps: () => ComponentProps<typeof NftHoldings>) => {
  const Host = () => <NftHoldings {...getProps()} />;
  return renderAtRoutes('/', [{ path: '/', component: () => Promise.resolve(Host) }]);
};
