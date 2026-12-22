import { render } from '@testing-library/react';
import { MemoryRouter, View, createRoutes, useMatched } from '@native-router/react';
import { NavButton } from '../navButton';
import Search from '@/views/Search';

export const renderSearch = (initial: string, navTargets: string[] = []) => {
  // Page stubs expose the chain they were opened on, so tests can assert
  // not just "navigated to the address page" but WHICH chain's page.
  // Page stubs expose the chain they were opened on, so tests can assert
  // not just "navigated" but WHICH chain's page.
  const AddressPage = () => {
    const { params } = useMatched();
    return <div data-testid={`address-chain-${params.chainId}`}>address-page</div>;
  };
  const TxPage = () => {
    const { params } = useMatched();
    return <div data-testid={`tx-chain-${params.chainId}`}>tx-page</div>;
  };
  const BlockPage = () => <div data-testid="block-page">block-page</div>;

  // Stand-in for the header's dispatch: navigates exactly like
  // TopNavigation's goTo (push, full URL), so tests can drive the
  // mounted-view URL changes the deep-link guard must react to.
  return render(
    <MemoryRouter
      routes={createRoutes([
        { path: '/search', component: () => Search },
        { path: '/chain/:chainId/address/:address', component: () => AddressPage },
        { path: '/chain/:chainId/tx/:hash', component: () => TxPage },
        { path: '/chain/:chainId/block/:blockNumber', component: () => BlockPage },
      ])}
      initialEntries={[initial]}
    >
      <View />
      {navTargets.map(to => (
        <NavButton key={to} to={to} />
      ))}
    </MemoryRouter>,
  );
};
