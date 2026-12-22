import {
  parseTransaction,
  recoverTransactionAddress,
  type Hex,
  type TransactionSerialized,
} from 'viem';

export type DecodedRawTransaction = {
  type: 'legacy' | 'eip2930' | 'eip1559' | 'eip4844' | 'eip7702';
  chainId: number | null;
  from: `0x${string}` | null;
  to: `0x${string}` | null;
  value: bigint;
  nonce: bigint;
  gas: bigint;
  gasPrice?: bigint;
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
  maxFeePerBlobGas?: bigint;
  blobVersionedHashes?: `0x${string}`[];
  accessListLength?: number;
  authorizationListLength?: number;
  dataByteLength: number;
  dataPreview: string;
};

export type RawTransactionDecodeResult =
  { ok: true; tx: DecodedRawTransaction } | { ok: false; error: string };

const DATA_PREVIEW_HEX_CHARS = 136;

const ERROR_CAUSE_MAX_CHARS = 140;

const HEX_BODY_PATTERN = /^(?:[0-9a-fA-F]{2})*$/;

function invalid(reason: string): RawTransactionDecodeResult {
  return { ok: false, error: `Not a valid signed raw transaction (${reason}).` };
}

export async function decodeRawTransaction(raw: string): Promise<RawTransactionDecodeResult> {
  if (typeof raw !== 'string') return invalid('input must be a string');
  const trimmed = raw.trim();
  if (trimmed === '') return invalid('input is empty');
  if (!trimmed.startsWith('0x')) return invalid('input must be a 0x-prefixed hex string');
  const body = trimmed.slice(2);
  if (body === '') return invalid('input has no bytes after the 0x prefix');
  if (body.length % 2 !== 0) return invalid('hex payload has an odd number of digits');
  if (!HEX_BODY_PATTERN.test(body))
    return invalid('hex payload contains non-hexadecimal characters');

  let parsed;
  try {
    parsed = parseTransaction(trimmed as Hex);
  } catch (error) {
    return invalid(describeError(error));
  }

  const tx: DecodedRawTransaction = {
    type: parsed.type ?? 'legacy',
    chainId: parsed.chainId ?? null,
    from: await recoverSender(trimmed as Hex),
    to: parsed.to ?? null,
    value: parsed.value ?? 0n,
    nonce: BigInt(parsed.nonce ?? 0),
    gas: parsed.gas ?? 0n,
    dataByteLength: dataByteLengthOf(parsed.data),
    dataPreview: dataPreviewOf(parsed.data),
  };

  if (parsed.gasPrice !== undefined) tx.gasPrice = parsed.gasPrice;
  if (parsed.maxFeePerGas !== undefined) tx.maxFeePerGas = parsed.maxFeePerGas;
  if (parsed.maxPriorityFeePerGas !== undefined)
    tx.maxPriorityFeePerGas = parsed.maxPriorityFeePerGas;
  if (parsed.maxFeePerBlobGas !== undefined) tx.maxFeePerBlobGas = parsed.maxFeePerBlobGas;
  if (parsed.blobVersionedHashes !== undefined)
    tx.blobVersionedHashes = [...parsed.blobVersionedHashes];

  if (
    tx.type === 'eip2930' ||
    tx.type === 'eip1559' ||
    tx.type === 'eip4844' ||
    tx.type === 'eip7702'
  ) {
    tx.accessListLength = parsed.accessList?.length ?? 0;
  }
  if (tx.type === 'eip7702') {
    tx.authorizationListLength = parsed.authorizationList?.length ?? 0;
  }

  return { ok: true, tx };
}

async function recoverSender(serialized: Hex): Promise<`0x${string}` | null> {
  try {
    return await recoverTransactionAddress({
      serializedTransaction: serialized as TransactionSerialized,
    });
  } catch {
    return null;
  }
}

function dataByteLengthOf(data: Hex | undefined): number {
  return ((data?.length ?? 2) - 2) / 2;
}

function dataPreviewOf(data: Hex | undefined): string {
  const body = data?.slice(2) ?? '';
  return body.length > DATA_PREVIEW_HEX_CHARS
    ? `0x${body.slice(0, DATA_PREVIEW_HEX_CHARS)}…`
    : (data ?? '0x');
}

function describeError(error: unknown): string {
  const short = (error as { shortMessage?: unknown } | null)?.shortMessage;
  const message =
    typeof short === 'string' && short !== ''
      ? short
      : error instanceof Error && error.message !== ''
        ? error.message
        : 'unrecognized error';
  const flat = message.replace(/\s+/g, ' ').trim();
  return flat.length > ERROR_CAUSE_MAX_CHARS
    ? `${flat.slice(0, ERROR_CAUSE_MAX_CHARS - 3)}...`
    : flat;
}
