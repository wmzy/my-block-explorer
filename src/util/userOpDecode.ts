import {
  decodeAbiParameters,
  encodeAbiParameters,
  encodeEventTopics,
  getAddress,
  parseAbi,
  parseAbiParameters,
  slice,
  toFunctionSelector,
  type Address,
  type Hex,
} from 'viem';

export type UserOpVersion = 'v0.6' | 'v0.7' | 'v0.8';

export type DecodedUserOp = {
  sender: Address;
  nonce: bigint;
  paymaster: Address | null;
  callDataSelector: Hex;
  initCodePresent: boolean;
  gasLimits: { call: bigint; verification: bigint; pre: bigint };
};

export type UserOpEventResult = {
  success: boolean;
  actualGasCost: bigint;
  actualGasUsed: bigint;
};

export type DecodedUserOperationEvent = {
  sender: Address;
  paymaster: Address | null;
  nonce: bigint;
  success: boolean;
  actualGasCost: bigint;
  actualGasUsed: bigint;
  variant: 'v0.6/v0.7' | 'v0.8';
};

type UserOpLogLike = { topics?: readonly string[] | null; data?: string | null };

export const ENTRY_POINT_ADDRESSES: Record<UserOpVersion, Address> = {
  'v0.6': '0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789',
  'v0.7': '0x0000000071727De22E5E9d8BAf0edAc6f37da032',
  'v0.8': '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108',
};

const ENTRY_POINT_VERSIONS = ['v0.6', 'v0.7', 'v0.8'] as const satisfies readonly UserOpVersion[];

const ENTRY_POINT_VERSION_BY_ADDRESS = new Map<string, UserOpVersion>(
  ENTRY_POINT_VERSIONS.map(
    version => [ENTRY_POINT_ADDRESSES[version].toLowerCase(), version] as const,
  ),
);

export function entryPointVersionForAddress(addr: string | null | undefined): UserOpVersion | null {
  if (!addr?.startsWith('0x')) return null;
  return ENTRY_POINT_VERSION_BY_ADDRESS.get(addr.toLowerCase()) ?? null;
}

const USER_OPERATION_EVENT_ABI = parseAbi([
  'event UserOperationEvent(address indexed sender, address indexed paymaster, uint256 indexed nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)',
]);
const USER_OPERATION_EVENT_V8_ABI = parseAbi([
  'event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)',
]);

export const userOperationEventTopic0: Hex = encodeEventTopics({
  abi: USER_OPERATION_EVENT_ABI,
  eventName: 'UserOperationEvent',
})[0];
export const userOperationEventV8Topic0: Hex = encodeEventTopics({
  abi: USER_OPERATION_EVENT_V8_ABI,
  eventName: 'UserOperationEvent',
})[0];
export const USER_OPERATION_EVENT_TOPICS: readonly Hex[] = [
  userOperationEventTopic0,
  userOperationEventV8Topic0,
];

const CLASSIC_TOPIC0_LOWER = userOperationEventTopic0.toLowerCase();
const V8_TOPIC0_LOWER = userOperationEventV8Topic0.toLowerCase();

const CLASSIC_EVENT_DATA_PARAMS = parseAbiParameters('bool, uint256, uint256');
const V8_EVENT_DATA_PARAMS = parseAbiParameters('uint256, bool, uint256, uint256');

const V6_HANDLE_OPS_SIGNATURE =
  'function handleOps((address,uint256,bytes,bytes,uint256,uint256,uint256,uint256,uint256,bytes,bytes)[] ops, address beneficiary)';
const PACKED_HANDLE_OPS_SIGNATURE =
  'function handleOps((address,uint256,bytes,bytes,bytes32,uint256,bytes32,bytes,bytes)[] ops, address beneficiary)';

const V6_HANDLE_OPS_SELECTOR = toFunctionSelector(V6_HANDLE_OPS_SIGNATURE);
const PACKED_HANDLE_OPS_SELECTOR = toFunctionSelector(PACKED_HANDLE_OPS_SIGNATURE);

const V6_OPS_PARAMS = parseAbiParameters(
  '(address,uint256,bytes,bytes,uint256,uint256,uint256,uint256,uint256,bytes,bytes)[] ops, address beneficiary',
);
const PACKED_OPS_PARAMS = parseAbiParameters(
  '(address,uint256,bytes,bytes,bytes32,uint256,bytes32,bytes,bytes)[] ops, address beneficiary',
);

const UINT_128_MASK = (1n << 128n) - 1n;

function paymasterFrom(paymasterAndData: Hex): Address | null {
  if (paymasterAndData.length < 42) return null;
  return getAddress(slice(paymasterAndData, 0, 20));
}

function callDataSelectorOf(callData: Hex): Hex {
  return callData.length >= 10 ? slice(callData, 0, 4) : '0x';
}

function addressFromTopicWord(topic: string): Address {
  return getAddress(slice(topic as Hex, 12));
}

function addressOrNullFromTopicWord(topic: string): Address | null {
  const word = slice(topic as Hex, 12);
  if (BigInt(word) === 0n) return null;
  return getAddress(word);
}

function decodeV6OpsTail(tail: Hex): DecodedUserOp[] | null {
  const decoded = decodeAbiParameters(V6_OPS_PARAMS, tail);
  if (encodeAbiParameters(V6_OPS_PARAMS, decoded).toLowerCase() !== tail.toLowerCase()) return null;
  const [ops] = decoded;
  return ops.map(op => ({
    sender: getAddress(op[0]),
    nonce: op[1],
    paymaster: paymasterFrom(op[9]),
    callDataSelector: callDataSelectorOf(op[3]),
    initCodePresent: op[2].length > 2,
    gasLimits: { call: op[4], verification: op[5], pre: op[6] },
  }));
}

function decodePackedOpsTail(tail: Hex): DecodedUserOp[] | null {
  const decoded = decodeAbiParameters(PACKED_OPS_PARAMS, tail);
  if (encodeAbiParameters(PACKED_OPS_PARAMS, decoded).toLowerCase() !== tail.toLowerCase())
    return null;
  const [ops] = decoded;
  return ops.map(op => {
    const accountGasLimits = BigInt(op[4]);
    return {
      sender: getAddress(op[0]),
      nonce: op[1],
      paymaster: paymasterFrom(op[7]),
      callDataSelector: callDataSelectorOf(op[3]),
      initCodePresent: op[2].length > 2,
      gasLimits: {
        call: accountGasLimits & UINT_128_MASK,
        verification: accountGasLimits >> 128n,
        pre: op[5],
      },
    };
  });
}

type HandleOpsWire = {
  selector: Hex;
  decodeTail: (tail: Hex) => DecodedUserOp[] | null;
};

const HANDLE_OPS_WIRES: Record<UserOpVersion, HandleOpsWire> = {
  'v0.6': { selector: V6_HANDLE_OPS_SELECTOR, decodeTail: decodeV6OpsTail },
  'v0.7': { selector: PACKED_HANDLE_OPS_SELECTOR, decodeTail: decodePackedOpsTail },
  'v0.8': { selector: PACKED_HANDLE_OPS_SELECTOR, decodeTail: decodePackedOpsTail },
};

export function decodeHandleOps(data: string, version: UserOpVersion): DecodedUserOp[] | null {
  try {
    if (!data.startsWith('0x') || data.length < 10) return null;
    const wire = HANDLE_OPS_WIRES[version];
    if (data.slice(0, 10).toLowerCase() !== wire.selector.toLowerCase()) return null;
    return wire.decodeTail(slice(data as Hex, 4));
  } catch {
    return null;
  }
}

function decodeUserOperationEvent(log: UserOpLogLike): DecodedUserOperationEvent | null {
  try {
    const topics = log.topics ?? [];
    const topic0 = topics[0]?.toLowerCase();
    if (topic0 === CLASSIC_TOPIC0_LOWER) {
      if (topics.length !== 4) return null;
      const [success, actualGasCost, actualGasUsed] = decodeAbiParameters(
        CLASSIC_EVENT_DATA_PARAMS,
        (log.data ?? '0x') as Hex,
      );
      return {
        sender: addressFromTopicWord(topics[1]),
        paymaster: addressOrNullFromTopicWord(topics[2]),
        nonce: BigInt(topics[3]),
        success,
        actualGasCost,
        actualGasUsed,
        variant: 'v0.6/v0.7',
      };
    }
    if (topic0 === V8_TOPIC0_LOWER) {
      if (topics.length !== 4) return null;
      const [nonce, success, actualGasCost, actualGasUsed] = decodeAbiParameters(
        V8_EVENT_DATA_PARAMS,
        (log.data ?? '0x') as Hex,
      );
      return {
        sender: addressFromTopicWord(topics[2]),
        paymaster: addressOrNullFromTopicWord(topics[3]),
        nonce,
        success,
        actualGasCost,
        actualGasUsed,
        variant: 'v0.8',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function decodeUserOperationEvents(
  logs: readonly UserOpLogLike[],
): DecodedUserOperationEvent[] {
  const events: DecodedUserOperationEvent[] = [];
  for (const log of logs) {
    const event = decodeUserOperationEvent(log);
    if (event) events.push(event);
  }
  return events;
}

export function matchUserOpResults(
  logs: readonly UserOpLogLike[],
  decodedOps: readonly DecodedUserOp[],
): (UserOpEventResult | undefined)[] {
  const resultsByOpKey = new Map<string, UserOpEventResult>();
  for (const event of decodeUserOperationEvents(logs)) {
    resultsByOpKey.set(`${event.sender.toLowerCase()}:${event.nonce}`, {
      success: event.success,
      actualGasCost: event.actualGasCost,
      actualGasUsed: event.actualGasUsed,
    });
  }
  return decodedOps.map(op => resultsByOpKey.get(`${op.sender.toLowerCase()}:${op.nonce}`));
}
