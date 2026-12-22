import { render } from '@testing-library/react';
import { MemoryRouter, View, createRoutes, type Route } from '@native-router/react';

// Multi-route sibling of testBed's renderAt (no SearchProbe): for views
// that link or navigate across routes, with stubs for the neighbours.
export const renderAtRoutes = (path: string, routes: Route[]) =>
  render(
    <MemoryRouter routes={createRoutes(routes)} initialEntries={[path]}>
      <View />
    </MemoryRouter>,
  );
