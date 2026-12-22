import { vi } from 'vitest';

export const mockUseGasHistory = vi.fn<(...args: unknown[]) => unknown>();

vi.mock('@/services/gasHistory', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/gasHistory')>();
  return { ...actual, useGasHistory: (...args: unknown[]) => mockUseGasHistory(...args) };
});
