import { decodeEventLog, type Abi, type Hex } from 'viem';

import type { RpcLogEntry } from '@/util/blockRpcData';
import { formatCallArgs } from '@/util/txDecode';

// ABI-decode attempt for one receipt log against the called contract's
// ABI: the canonical `Name(args)` string, or null when the ABI is absent,
// the emitter is not the called contract, or the topics/data do not match
// any ABI event. Shared by EventLogEntry (renders the string) and the
// page-level unknown-selector collector (needs the same "did this log
// decode?" answer to decide which topic0s are worth an openchain lookup).
export const decodeLogSignature = (
  log: RpcLogEntry,
  abi: Abi | null,
  toAddress: string,
): string | null => {
  const canDecode =
    abi !== null && toAddress.length > 0 && log.address.toLowerCase() === toAddress.toLowerCase();
  if (!canDecode) return null;
  try {
    const event = decodeEventLog({
      abi,
      data: log.data as Hex,
      topics: log.topics as [Hex, ...Hex[]],
    });
    const rawArgs: unknown = event.args;
    const args = Array.isArray(rawArgs)
      ? rawArgs
      : Object.values((rawArgs as Record<string, unknown>) ?? {});
    // viem types eventName as possibly-undefined for generic ABIs; skip
    // the signature when the name is missing and fall back to raw.
    return event.eventName !== undefined
      ? args.length > 0
        ? `${event.eventName}(${formatCallArgs(args)})`
        : event.eventName
      : null;
  } catch {
    // Selector/shape mismatch against the ABI — fall back to raw.
    return null;
  }
};
