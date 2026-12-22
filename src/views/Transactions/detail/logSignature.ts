import { decodeEventLog, type Abi, type Hex } from 'viem';

import type { RpcLogEntry } from '@/util/blockRpcData';
import { formatCallArgs } from '@/util/txDecode';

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
    return event.eventName !== undefined
      ? args.length > 0
        ? `${event.eventName}(${formatCallArgs(args)})`
        : event.eventName
      : null;
  } catch {
    return null;
  }
};
