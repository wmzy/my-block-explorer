import { useEffect, useState } from 'react';
import type { Chain } from 'viem';

import { parseHexQuantity } from '@/util/strictInteger';
import { t } from '@/i18n';

export type EIP1193Provider = {
  request(args: { method: string; params?: unknown[] | Record<string, unknown> }): Promise<unknown>;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener(event: string, listener: (...args: unknown[]) => void): unknown;
};

type WalletTransactionRequest = {
  from: string;
  to: string;
  data: string;
  value?: string;
};

type WalletChainOutcome = 'ok' | 'switched' | 'rejected' | 'unknown_chain';

const CODE_USER_REJECTED = 4001;
const CODE_CHAIN_UNKNOWN = 4902;

function getInjectedProvider(): EIP1193Provider | null {
  if (typeof window === 'undefined') return null;
  const ethereum = (window as unknown as { ethereum?: unknown }).ethereum;
  if (ethereum === null || typeof ethereum !== 'object') return null;
  const candidate = ethereum as Partial<EIP1193Provider>;
  if (
    typeof candidate.request !== 'function' ||
    typeof candidate.on !== 'function' ||
    typeof candidate.removeListener !== 'function'
  ) {
    return null;
  }
  return ethereum as EIP1193Provider;
}

export function useInjectedProvider(): EIP1193Provider | null {
  const [provider, setProvider] = useState<EIP1193Provider | null>(() => getInjectedProvider());

  useEffect(() => {
    const injected = getInjectedProvider();
    setProvider(injected);
    if (injected === null) return;
    const refresh = () => setProvider(getInjectedProvider());
    injected.on('chainChanged', refresh);
    injected.on('accountsChanged', refresh);
    return () => {
      injected.removeListener('chainChanged', refresh);
      injected.removeListener('accountsChanged', refresh);
    };
  }, []);

  return provider;
}

export async function walletChainId(provider: EIP1193Provider): Promise<number | null> {
  try {
    const result = await provider.request({ method: 'eth_chainId' });
    return parseHexQuantity(result);
  } catch {
    return null;
  }
}

export async function requestAccounts(provider: EIP1193Provider): Promise<string[]> {
  const result = await provider.request({ method: 'eth_requestAccounts' });
  if (!Array.isArray(result)) return [];
  return result.filter((account): account is string => typeof account === 'string');
}

export async function sendWalletTransaction(
  provider: EIP1193Provider,
  tx: WalletTransactionRequest,
): Promise<string> {
  const result = await provider.request({ method: 'eth_sendTransaction', params: [tx] });
  if (typeof result !== 'string' || !/^0x[0-9a-fA-F]+$/.test(result)) {
    throw new Error(
      t('errors.walletUnexpectedHash', { value: safeStringify(result) }),
    );
  }
  return result;
}

export async function ensureWalletChain(
  provider: EIP1193Provider,
  chainInfo: Chain | null,
): Promise<WalletChainOutcome> {
  if (chainInfo === null) return 'unknown_chain';

  const current = await walletChainId(provider);
  if (current === chainInfo.id) return 'ok';

  const chainId = `0x${chainInfo.id.toString(16)}`;
  try {
    await provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId }],
    });
    return 'switched';
  } catch (switchError) {
    if (providerErrorCode(switchError) === CODE_CHAIN_UNKNOWN) {
      try {
        await provider.request({
          method: 'wallet_addEthereumChain',
          params: [
            {
              chainId,
              chainName: chainInfo.name,
              nativeCurrency: chainInfo.nativeCurrency,
              rpcUrls: chainInfo.rpcUrls.default.http,
            },
          ],
        });
        return 'switched';
      } catch (addError) {
        if (providerErrorCode(addError) === CODE_USER_REJECTED) return 'rejected';
        throw addError;
      }
    }
    if (providerErrorCode(switchError) === CODE_USER_REJECTED) return 'rejected';
    throw switchError;
  }
}

export function isUserRejected(error: unknown): boolean {
  return providerErrorCode(error) === CODE_USER_REJECTED;
}

export function providerErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message !== '') return error.message;
  const stringified = safeStringify(error);
  return stringified === '' ? t('errors.unknownWalletError') : stringified;
}

function providerErrorCode(error: unknown): number | null {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'number') return code;
  }
  return null;
}

function safeStringify(value: unknown): string {
  try {
    const stringified = JSON.stringify(value);
    return stringified ?? String(value);
  } catch {
    return String(value);
  }
}
