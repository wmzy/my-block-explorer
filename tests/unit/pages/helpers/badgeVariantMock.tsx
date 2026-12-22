import { vi } from 'vitest';
import type { ReactNode } from 'react';

// Renders the variant the view PICKS as data-variant (linaria classnames are
// opaque in tests). Import it BEFORE any `@/` import.
vi.mock('@/components/ui/Badge', () => ({
  Badge: ({ variant = 'default', children }: { variant?: string; children: ReactNode }) => (
    <span data-variant={variant}>{children}</span>
  ),
}));
