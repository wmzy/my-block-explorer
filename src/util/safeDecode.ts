import { decodeFunctionData, encodeFunctionData, parseAbi, type Hex } from 'viem';

const SAFE_EXEC_ABI = parseAbi([
  'function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address payable refundReceiver, bytes signatures) payable returns (bool success)',
]);

const SAFE_EXEC_SELECTOR = '0x6a761202';

const isHexString = (value: unknown): value is `0x${string}` =>
  typeof value === 'string' && /^0x(?:[0-9a-fA-F]{2})*$/.test(value);

export type SafeOperation = 'CALL' | 'DELEGATECALL';

export type DecodedSafeExecTransaction = {
  to: string;
  value: bigint;
  data: string;
  operation: SafeOperation;
  safeTxGas: bigint;
  baseGas: bigint;
  gasPrice: bigint;
  gasToken: string;
  refundReceiver: string;
  signatures: string;
  signatureByteLength: number;
  approximateSignatureCount: number;
};

export function decodeSafeExecTransaction(
  calldata: string | undefined,
): DecodedSafeExecTransaction | null {
  if (typeof calldata !== 'string' || calldata.length < 10) return null;
  if (calldata.slice(0, 10).toLowerCase() !== SAFE_EXEC_SELECTOR) return null;

  let args: readonly unknown[];
  try {
    const decoded = decodeFunctionData({ abi: SAFE_EXEC_ABI, data: calldata as Hex });
    if (!Array.isArray(decoded.args)) return null;
    args = decoded.args;
  } catch {
    return null;
  }

  if (args.length !== 10) return null;
  const [
    to,
    value,
    data,
    operation,
    safeTxGas,
    baseGas,
    gasPrice,
    gasToken,
    refundReceiver,
    signatures,
  ] = args as readonly [
    unknown,
    unknown,
    unknown,
    unknown,
    unknown,
    unknown,
    unknown,
    unknown,
    unknown,
    unknown,
  ];
  if (
    !isHexString(to) ||
    typeof value !== 'bigint' ||
    !isHexString(data) ||
    typeof operation !== 'number' ||
    typeof safeTxGas !== 'bigint' ||
    typeof baseGas !== 'bigint' ||
    typeof gasPrice !== 'bigint' ||
    !isHexString(gasToken) ||
    !isHexString(refundReceiver) ||
    !isHexString(signatures)
  ) {
    return null;
  }

  if (operation !== 0 && operation !== 1) return null;

  try {
    const roundTrip = encodeFunctionData({
      abi: SAFE_EXEC_ABI,
      args: [
        to,
        value,
        data,
        operation,
        safeTxGas,
        baseGas,
        gasPrice,
        gasToken,
        refundReceiver,
        signatures,
      ],
    });
    if (roundTrip !== calldata.toLowerCase()) return null;
  } catch {
    return null;
  }

  const signatureByteLength = Math.max(0, Math.floor((signatures.length - 2) / 2));

  return {
    to,
    value,
    data,
    operation: operation === 1 ? 'DELEGATECALL' : 'CALL',
    safeTxGas,
    baseGas,
    gasPrice,
    gasToken,
    refundReceiver,
    signatures,
    signatureByteLength,
    approximateSignatureCount: Math.floor(signatureByteLength / 65),
  };
}
