import { vi } from 'vitest';

const { mockFetchSearch, mockFetchChainSearch, mockRecordHistory, mockReadRememberedChainId } =
  vi.hoisted(() => ({
    mockFetchSearch: vi.fn(),
    mockFetchChainSearch: vi.fn(),
    mockRecordHistory: vi.fn(),
    mockReadRememberedChainId: vi.fn(),
  }));

export { mockFetchSearch, mockFetchChainSearch, mockRecordHistory, mockReadRememberedChainId };

vi.mock('@/services/search', () => ({
  fetchSearch: mockFetchSearch,
  fetchChainSearch: mockFetchChainSearch,
}));

vi.mock('@/services/searchHistory', () => ({
  recordSearchHistoryEntry: mockRecordHistory,
}));

vi.mock('@/views/Home/Landing', () => ({
  readRememberedChainId: mockReadRememberedChainId,
}));
