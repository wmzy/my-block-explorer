import { useState, useEffect } from 'react';
import {
  readSessionItem,
  readStorageItem,
  removeSessionItem,
  removeStorageItem,
  writeStorageItem,
} from '@/util/storageAccess';
import { CUSTOM_ABI_STORAGE_PREFIX } from '@/util/storageKeys';

// localStorage persistence for the pasted custom ABI (the raw string),
// scoped per chain + address so an ABI never leaks across contracts.
// localStorage (not sessionStorage) keeps the unlock across browser
// sessions. Access goes through the guarded helpers
// (util/storageAccess.ts) — browsers can throw on storage in private
// modes or after storage policy changes.
const customAbiStorageKey = (chainId: number, address: string) =>
  `${CUSTOM_ABI_STORAGE_PREFIX}${chainId}:${address.toLowerCase()}`;

const readStoredCustomAbi = (chainId: number, address: string): string | null => {
  const key = customAbiStorageKey(chainId, address);
  const stored = readStorageItem(key);
  if (stored !== null) return stored;
  // One-time migration from the legacy sessionStorage entry: adopt it
  // into localStorage and drop the legacy copy so it cannot resurrect
  // after a Clear — but only once the durable copy has actually landed
  // (a failed adoption keeps the session copy for the next load).
  const legacy = readSessionItem(key);
  if (legacy !== null && writeStorageItem(key, legacy)) {
    removeSessionItem(key);
    return legacy;
  }
  return null;
};

// The pasted custom ABI and its localStorage restore, scoped to one contract
// (chain + address).
export function useStoredCustomAbi(chainId: number, address: string) {
  // Raw pasted ABI (exactly the string that was applied), lazily restored
  // from localStorage so a reload keeps the unlock.
  const [customAbiRaw, setCustomAbiRaw] = useState<string | null>(() =>
    readStoredCustomAbi(chainId, address),
  );

  // The route reuses the page component across chains/addresses (params
  // change without a remount): re-read the per-contract key whenever they
  // change.
  useEffect(() => {
    setCustomAbiRaw(readStoredCustomAbi(chainId, address));
  }, [chainId, address]);

  const handleApplyCustomAbi = (raw: string) => {
    setCustomAbiRaw(raw);
    const key = customAbiStorageKey(chainId, address);
    writeStorageItem(key, raw);
    // Drop any legacy sessionStorage copy so it cannot resurrect a
    // cleared ABI on the next load.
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
