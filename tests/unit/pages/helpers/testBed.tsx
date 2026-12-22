import type { ComponentType } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter, View, createRoutes, useSearchParams } from '@native-router/react';

// Renders the current search string so ?page= writes are observable.
export const SearchProbe = () => {
  const [searchParams] = useSearchParams();
  return <div data-testid="search-probe">{searchParams.toString()}</div>;
};

export const renderAt = (path: string, routePath: string, ViewComponent: ComponentType) =>
  render(
    <MemoryRouter
      routes={createRoutes([{ path: routePath, component: () => ViewComponent }])}
      initialEntries={[path]}
    >
      <SearchProbe />
      <View />
    </MemoryRouter>,
  );
