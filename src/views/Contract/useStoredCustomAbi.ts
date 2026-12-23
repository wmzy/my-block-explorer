import { useState, useEffect } from 'react';
import {
  readSessionItem,
  readStorageItem,
  removeSessionItem,
  removeStorageItem,
  writeStorageItem,
} from '@/util/storageAccess';
import { CUSTOM_ABI_STORAGE_PREFIX } from '@/util/storageKeys';

const customAbiStorageKey = (chainId: number, address: string) =>
  `${CUSTOM_ABI_STORAGE_PREFIX}${chainId}:${address.toLowerCase()}`;

export function readStoredCustomAbi(chainId: number, address: string): string | null {
  const key = customAbiStorageKey(chainId, address);
  const stored = readStorageItem(key);
  if (stored !== null) return stored;
  const legacy = readSessionItem(key);
  if (legacy !== null && writeStorageItem(key, legacy)) {
    removeSessionItem(key);
    return legacy;
  }
  return null;
}

export function useStoredCustomAbi(chainId: number, address: string) {
  const [customAbiRaw, setCustomAbiRaw] = useState<string | null>(() =>
    readStoredCustomAbi(chainId, address),
  );

  useEffect(() => {
    setCustomAbiRaw(readStoredCustomAbi(chainId, address));
  }, [chainId, address]);

  const handleApplyCustomAbi = (raw: string) => {
    setCustomAbiRaw(raw);
    const key = customAbiStorageKey(chainId, address);
    writeStorageItem(key, raw);
    removeSessionItem(key);
  };

  const handleClearCustomAbi = () => {
    setCustomAbiRaw(null);
    const key = customAbiStorageKey(chainId, address);
    removeStorageItem(key);
    removeSessionItem(key);
  };

  return { customAbiRaw, handleApplyCustomAbi, handleClearCustomAbi };
}
