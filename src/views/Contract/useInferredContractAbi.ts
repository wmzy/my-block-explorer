import { useEffect, useState } from 'react';
import { getContractCode } from '@/util/realTimeData';
import { inferAbiFromBytecode, type InferredFunction } from '@/util/inferredAbi';
import { errorMessage } from '@/util/errorHandler';
import { t } from '@/i18n';

export type InferredContractAbiState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; functions: readonly InferredFunction[] }
  | { status: 'error'; message: string };

// Fetches runtime bytecode for an address with no ABI and runs evmole in the
// browser to guess its functions. Disabled callers stay idle (no RPC).
export function useInferredContractAbi({
  chainId,
  address,
  enabled,
}: {
  chainId: number;
  address: string;
  enabled: boolean;
}): InferredContractAbiState {
  const [state, setState] = useState<InferredContractAbiState>({ status: 'idle' });

  useEffect(() => {
    if (!enabled) {
      setState({ status: 'idle' });
      return;
    }
    let cancelled = false;
    setState({ status: 'loading' });
    void (async () => {
      try {
        const code = await getContractCode(chainId, address);
        if (cancelled) return;
        if (!code || code === '0x') {
          setState({ status: 'error', message: t('contract.inferred.noBytecode') });
          return;
        }
        const functions = await inferAbiFromBytecode(code);
        if (cancelled) return;
        setState({ status: 'ready', functions });
      } catch (error) {
        if (cancelled) return;
        setState({
          status: 'error',
          message: errorMessage(error, t('contract.inferred.unknownError')),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chainId, address, enabled]);

  return state;
}
