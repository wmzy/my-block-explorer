import { HTTPException } from 'hono/http-exception';
import {
  isValidTransactionHash,
  isValidBlockNumber,
  parseChainAndAddressParams,
} from '../util/validation';
import { addressVerdict } from '../util/address';
import { isChainSupported } from '../config/chains';

export function getValidatedAddress(address: string) {
  const verdict = addressVerdict(address);
  if (verdict.tier === 'invalid-shape') {
    throw new HTTPException(400, { message: 'Invalid address format' });
  }
  if (verdict.tier === 'invalid-checksum') {
    throw new HTTPException(400, { message: 'Invalid address checksum' });
  }
  return verdict.checksummed;
}

export function getValidatedChainId(chainId: string | number): number {
  const id = typeof chainId === 'string' ? Number(chainId) : chainId;

  if (!Number.isSafeInteger(id) || id <= 0 || !/^\d+$/.test(String(chainId))) {
    throw new HTTPException(400, { message: 'Invalid chain ID' });
  }

  if (!isChainSupported(id)) {
    throw new HTTPException(400, { message: 'Unsupported chain' });
  }

  return id;
}

export function parseChainAndAddressRequest(
  chainIdStr: string,
  addressStr: string,
): { chainId: number; address: `0x${string}` } | { error: string; message: string } {
  const parsed = parseChainAndAddressParams(chainIdStr, addressStr);
  if ('error' in parsed) return { error: 'invalid_request', message: parsed.message };
  return parsed;
}

export function getValidatedTxHash(txHash: string): string {
  if (!txHash || !isValidTransactionHash(txHash)) {
    throw new HTTPException(400, { message: 'Invalid transaction hash' });
  }
  return txHash.toLowerCase();
}

export function getValidatedBlockNumber(blockNumber: string | number): number | string {
  if (blockNumber == null) {
    throw new HTTPException(400, { message: 'Invalid block number' });
  }

  if (blockNumber === 'latest') {
    return 'latest';
  }

  if (!isValidBlockNumber(blockNumber)) {
    throw new HTTPException(400, { message: 'Invalid block number' });
  }

  return typeof blockNumber === 'string' ? Number(blockNumber) : blockNumber;
}
