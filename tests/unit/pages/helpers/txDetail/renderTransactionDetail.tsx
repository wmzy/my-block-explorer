import { render } from '@testing-library/react';
import { MemoryRouter, View, createRoutes } from '@native-router/react';
import TransactionDetail from '@/views/Transactions/Detail';
import { TX_HASH } from './fixtures';

// The back button's fallback destination (also the second route's target).
const TxListStub = () => <div data-testid="tx-list" />;

const TX_DETAIL_ROUTE = { path: '/chain/:chainId/tx/:txHash', component: () => TransactionDetail };
const TX_LIST_ROUTE = { path: '/chain/:chainId/transactions', component: () => TxListStub };

// Mounts the tx-detail route alone; `txListRoute` adds the transactions-list
// stub the back button falls back to.
export const renderTransactionDetail = (
  path: string = `/chain/1/tx/${TX_HASH}`,
  { txListRoute = false }: { txListRoute?: boolean } = {},
) =>
  render(
    <MemoryRouter
      routes={createRoutes(txListRoute ? [TX_DETAIL_ROUTE, TX_LIST_ROUTE] : [TX_DETAIL_ROUTE])}
      initialEntries={[path]}
    >
      <View />
    </MemoryRouter>,
  );
