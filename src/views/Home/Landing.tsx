import { useCallback, useEffect, useState } from 'react';
import {
  commitReplace,
  preload,
  type BaseRoute,
  type RouterInstance,
} from '@native-router/core';
import { useMatched } from '@native-router/react';
import { useServiceDiscovery } from '@/hooks/ServiceDiscoveryContext';
import { getSortedChains, isChainSupported } from '@/config/chains';
import { LAST_CHAIN_STORAGE_KEY } from '@/util/storageKeys';
import { readStorageItem, writeStorageItem } from '@/util/storageAccess';
import { parseStrictInteger } from '@/util/validation';
import {
  GettingStarted,
  backendConnectedFromStatus,
  readOnboardingDismissed,
  shouldShowGettingStarted,
  writeOnboardingDismissed,
} from './GettingStarted';

export { LAST_CHAIN_STORAGE_KEY };

export function readRememberedChainId(): number | undefined {
  const remembered = parseStrictInteger(readStorageItem(LAST_CHAIN_STORAGE_KEY) ?? undefined);
  return remembered !== null && isChainSupported(remembered) ? remembered : undefined;
}

export function getPreferredChainId(): number {
  if (isChainSupported(1)) return 1;
  return getSortedChains()[0]?.id ?? 1;
}

export function resolveLandingChainPath(): string {
  const remembered = readRememberedChainId();
  return remembered !== undefined ? `/chain/${remembered}` : `/chain/${getPreferredChainId()}`;
}

export function rememberChainId(chainId: number): void {
  writeStorageItem(LAST_CHAIN_STORAGE_KEY, String(chainId));
}

export function redirectReplace<R extends BaseRoute>(
  router: RouterInstance<R>,
  to: string,
): Promise<void> {
  return preload(router, to).then(entry => commitReplace(router, entry.task, entry.location));
}

export default function Landing() {
  const { router } = useMatched();
  const { status } = useServiceDiscovery();
  const backendConnected = backendConnectedFromStatus(status);
  const [dismissed, setDismissed] = useState(readOnboardingDismissed);
  const showGuide = shouldShowGettingStarted({ backendConnected, dismissed });

  useEffect(() => {
    if (showGuide) return;
    redirectReplace(router, resolveLandingChainPath()).catch(() => undefined);
  }, [router, showGuide]);

  const handleDismiss = useCallback(() => {
    writeOnboardingDismissed();
    setDismissed(true);
  }, []);

  if (showGuide) {
    return <GettingStarted onDismiss={handleDismiss} backendConnected={backendConnected === true} />;
  }

  return null;
}
