import { vi } from 'vitest';
import type { EIP1193Provider } from '@/util/wallet';
import { TX_HASH } from './interactFixtures';

const DEFAULT_SENDER = '0x7777000000000000000000000000000000000001';

export type WalletScript = {
  chainId?: string;
  accounts?: string[];
  switchError?: Error;
  addError?: Error;
  sendError?: Error;
  txHash?: string;
};

export type RequestArgs = { method: string; params?: unknown[] | Record<string, unknown> };

// EIP-1193 stub: every method is scriptable and every request is recorded
// so assertions can check the exact method sequence and params.
export const makeWallet = (script: WalletScript = {}) => {
  const calls: RequestArgs[] = [];
  const request = async (args: RequestArgs): Promise<unknown> => {
    calls.push(args);
    switch (args.method) {
      case 'eth_chainId':
        return script.chainId ?? '0x1';
      case 'eth_requestAccounts':
        return script.accounts ?? [DEFAULT_SENDER];
      case 'wallet_switchEthereumChain':
        if (script.switchError) throw script.switchError;
        return null;
      case 'wallet_addEthereumChain':
        if (script.addError) throw script.addError;
        return null;
      case 'eth_sendTransaction':
        if (script.sendError) throw script.sendError;
        return script.txHash ?? TX_HASH;
      default:
        return null;
    }
  };
  const on = vi.fn();
  const removeListener = vi.fn();
  const provider: EIP1193Provider = { request, on, removeListener };
  return { provider, calls, on, removeListener };
};
