import { render } from '@testing-library/react';
import { MemoryRouter, View, createRoutes } from '@native-router/react';
import Home from '@/views/Home';

export const renderHome = (path: string = '/chain/1') =>
  render(
    <MemoryRouter
      routes={createRoutes([{ path: '/chain/:chainId', component: () => Home }])}
      initialEntries={[path]}
    >
      <View />
    </MemoryRouter>,
  );
