import { vi } from 'vitest';

// From/To cells resolve ENS inline; stubbed to the unresolved state so no
// test here touches the query layer or the network (resolution behavior
// lives in the EnsInline component tests).
vi.mock('@/services/ens', () => ({
  useEnsName: () => ({ data: null, loading: false }),
  useEnsAvatar: () => ({ data: null, loading: false }),
}));
