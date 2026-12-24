/** Coarse grouping used by the opcode gas table. */
export type OpcodeCategory =
  | 'arithmetic'
  | 'comparison'
  | 'bitwise'
  | 'crypto'
  | 'environment'
  | 'block'
  | 'stack'
  | 'memory'
  | 'storage'
  | 'control'
  | 'push'
  | 'dup'
  | 'swap'
  | 'log'
  | 'call'
  | 'create'
  | 'other';

export type OpcodeInfo = {
  code: number;
  name: string;
  category: OpcodeCategory;
  description: string;
  immediateBytes: number;
};

type Row = readonly [code: number, name: string, category: OpcodeCategory, description: string];

const EXECUTION_ROWS: readonly Row[] = [
  [0x00, 'STOP', 'control', 'Halt execution successfully.'],
  [0x01, 'ADD', 'arithmetic', 'Addition modulo 2^256.'],
  [0x02, 'MUL', 'arithmetic', 'Multiplication modulo 2^256.'],
  [0x03, 'SUB', 'arithmetic', 'Subtraction modulo 2^256.'],
  [0x04, 'DIV', 'arithmetic', 'Unsigned integer division.'],
  [0x05, 'SDIV', 'arithmetic', 'Signed integer division.'],
  [0x06, 'MOD', 'arithmetic', 'Unsigned remainder.'],
  [0x07, 'SMOD', 'arithmetic', 'Signed remainder.'],
  [0x08, 'ADDMOD', 'arithmetic', 'Modular addition (a + b) mod N.'],
  [0x09, 'MULMOD', 'arithmetic', 'Modular multiplication (a * b) mod N.'],
  [0x0a, 'EXP', 'arithmetic', 'Exponentiation a ** b.'],
  [0x0b, 'SIGNEXTEND', 'arithmetic', 'Extend the sign of a two complement integer.'],
  [0x10, 'LT', 'comparison', 'Unsigned less-than.'],
  [0x11, 'GT', 'comparison', 'Unsigned greater-than.'],
  [0x12, 'SLT', 'comparison', 'Signed less-than.'],
  [0x13, 'SGT', 'comparison', 'Signed greater-than.'],
  [0x14, 'EQ', 'comparison', 'Equality.'],
  [0x15, 'ISZERO', 'comparison', 'Test for zero.'],
  [0x16, 'AND', 'bitwise', 'Bitwise AND.'],
  [0x17, 'OR', 'bitwise', 'Bitwise OR.'],
  [0x18, 'XOR', 'bitwise', 'Bitwise XOR.'],
  [0x19, 'NOT', 'bitwise', 'Bitwise NOT.'],
  [0x1a, 'BYTE', 'bitwise', 'Read one byte of a 256-bit word.'],
  [0x1b, 'SHL', 'bitwise', 'Logical shift left.'],
  [0x1c, 'SHR', 'bitwise', 'Logical shift right.'],
  [0x1d, 'SAR', 'bitwise', 'Arithmetic shift right.'],
  [0x20, 'KECCAK256', 'crypto', 'Keccak-256 hash of a memory range.'],
  [0x30, 'ADDRESS', 'environment', 'Address of the executing contract.'],
  [0x31, 'BALANCE', 'environment', 'Balance of an account.'],
  [0x32, 'ORIGIN', 'environment', 'Sender of the transaction (tx.origin).'],
  [0x33, 'CALLER', 'environment', 'Address of the caller (msg.sender).'],
  [0x34, 'CALLVALUE', 'environment', 'Value sent with the call (msg.value).'],
  [0x35, 'CALLDATALOAD', 'environment', 'Read a 32-byte word of calldata.'],
  [0x36, 'CALLDATASIZE', 'environment', 'Size of the calldata in bytes.'],
  [0x37, 'CALLDATACOPY', 'environment', 'Copy calldata into memory.'],
  [0x38, 'CODESIZE', 'environment', 'Size of the executing code in bytes.'],
  [0x39, 'CODECOPY', 'environment', 'Copy the executing code into memory.'],
  [0x3a, 'GASPRICE', 'environment', 'Gas price of the transaction.'],
  [0x3b, 'EXTCODESIZE', 'environment', 'Code size of an account.'],
  [0x3c, 'EXTCODECOPY', 'environment', 'Copy the code of an account into memory.'],
  [0x3d, 'RETURNDATASIZE', 'environment', 'Size of the data returned by the last call.'],
  [0x3e, 'RETURNDATACOPY', 'environment', 'Copy return data of the last call into memory.'],
  [0x3f, 'EXTCODEHASH', 'environment', 'Code hash of an account.'],
  [0x40, 'BLOCKHASH', 'block', 'Hash of a recent block.'],
  [0x41, 'COINBASE', 'block', 'Beneficiary address of the current block.'],
  [0x42, 'TIMESTAMP', 'block', 'Timestamp of the current block.'],
  [0x43, 'NUMBER', 'block', 'Number of the current block.'],
  [0x44, 'PREVRANDAO', 'block', 'PrevRandao of the current block (DIFFICULTY before the merge).'],
  [0x45, 'GASLIMIT', 'block', 'Gas limit of the current block.'],
  [0x46, 'CHAINID', 'block', 'Id of the current chain.'],
  [0x47, 'SELFBALANCE', 'environment', 'Balance of the executing contract.'],
  [0x48, 'BASEFEE', 'block', 'Base fee of the current block.'],
  [0x49, 'BLOBHASH', 'block', 'Hash of a blob of the transaction.'],
  [0x4a, 'BLOBBASEFEE', 'block', 'Blob base fee of the current block.'],
  [0x50, 'POP', 'stack', 'Discard the top stack item.'],
  [0x51, 'MLOAD', 'memory', 'Read a 32-byte word from memory.'],
  [0x52, 'MSTORE', 'memory', 'Write a 32-byte word to memory.'],
  [0x53, 'MSTORE8', 'memory', 'Write one byte to memory.'],
  [0x54, 'SLOAD', 'storage', 'Read a storage slot.'],
  [0x55, 'SSTORE', 'storage', 'Write a storage slot.'],
  [0x56, 'JUMP', 'control', 'Jump to a JUMPDEST.'],
  [0x57, 'JUMPI', 'control', 'Conditionally jump to a JUMPDEST.'],
  [0x58, 'PC', 'control', 'Program counter of the current instruction.'],
  [0x59, 'MSIZE', 'memory', 'Size of the memory in bytes.'],
  [0x5a, 'GAS', 'environment', 'Gas remaining in the current frame.'],
  [0x5b, 'JUMPDEST', 'control', 'Valid target of a jump.'],
  [0x5c, 'TLOAD', 'storage', 'Read a transient storage slot.'],
  [0x5d, 'TSTORE', 'storage', 'Write a transient storage slot.'],
  [0x5e, 'MCOPY', 'memory', 'Copy a range within memory.'],
  [0x5f, 'PUSH0', 'push', 'Push the constant 0 onto the stack.'],
];

const SYSTEM_ROWS: readonly Row[] = [
  [0xf0, 'CREATE', 'create', 'Deploy a new contract from initcode.'],
  [0xf1, 'CALL', 'call', 'Call another account with value.'],
  [0xf2, 'CALLCODE', 'call', 'Call the code of another account in this storage context.'],
  [0xf3, 'RETURN', 'control', 'Return memory data and halt successfully.'],
  [0xf4, 'DELEGATECALL', 'call', 'Call the code of another account in the caller context.'],
  [0xf5, 'CREATE2', 'create', 'Deploy a contract at a deterministic address.'],
  [0xfa, 'STATICCALL', 'call', 'Call another account without state changes.'],
  [0xfd, 'REVERT', 'control', 'Revert with return data, refunding the unused gas.'],
  [0xfe, 'INVALID', 'control', 'Undefined instruction; consumes all gas.'],
  [0xff, 'SELFDESTRUCT', 'control', 'Send the balance to an account and destroy the contract.'],
];

const ordinalSuffix = (n: number): string => {
  const tail = n % 100;
  if (tail >= 11 && tail <= 13) return 'th';
  switch (n % 10) {
    case 1:
      return 'st';
    case 2:
      return 'nd';
    case 3:
      return 'rd';
    default:
      return 'th';
  }
};

const buildInfos = (): OpcodeInfo[] => {
  const infos: OpcodeInfo[] = [];
  const add = (
    code: number,
    name: string,
    category: OpcodeCategory,
    description: string,
    immediateBytes = 0,
  ): void => {
    infos.push({ code, name, category, description, immediateBytes });
  };
  for (const [code, name, category, description] of EXECUTION_ROWS) {
    add(code, name, category, description);
  }
  for (let n = 1; n <= 32; n += 1) {
    add(0x5f + n, `PUSH${n}`, 'push', `Push a ${n}-byte constant onto the stack.`, n);
  }
  for (let n = 1; n <= 16; n += 1) {
    add(0x7f + n, `DUP${n}`, 'dup', `Duplicate the ${n}${ordinalSuffix(n)} stack item.`);
  }
  for (let n = 1; n <= 16; n += 1) {
    const target = n + 1;
    add(
      0x8f + n,
      `SWAP${n}`,
      'swap',
      `Swap the top item with the ${target}${ordinalSuffix(target)} stack item.`,
    );
  }
  for (let n = 0; n <= 4; n += 1) {
    add(0xa0 + n, `LOG${n}`, 'log', `Append a log record with ${n} topic${n === 1 ? '' : 's'}.`);
  }
  for (const [code, name, category, description] of SYSTEM_ROWS) {
    add(code, name, category, description);
  }
  return infos;
};

const INFOS: readonly OpcodeInfo[] = buildInfos();

const buildNameIndex = (infos: readonly OpcodeInfo[]): Record<string, OpcodeInfo> => {
  // Null prototype so that lookups such as `toString` miss instead of hitting Object.prototype.
  const index = Object.create(null) as Record<string, OpcodeInfo>;
  for (const info of infos) index[info.name] = info;
  return index;
};

/** Every opcode defined on mainnet through Cancun, keyed by byte value. */
export const OPCODES_BY_CODE: ReadonlyMap<number, OpcodeInfo> = new Map(
  INFOS.map(info => [info.code, info]),
);

/** The same table keyed by the uppercase name nodes report in `structLogs[].op`. */
export const OPCODES_BY_NAME: Readonly<Record<string, OpcodeInfo>> = Object.freeze(
  buildNameIndex(INFOS),
);

/** `null` for names outside the table (the lookup is case-sensitive). */
export const opcodeInfo = (op: string): OpcodeInfo | null => OPCODES_BY_NAME[op] ?? null;

/** `'other'` for names outside the table. */
export const opcodeCategory = (op: string): OpcodeCategory =>
  OPCODES_BY_NAME[op]?.category ?? 'other';

/** Opcodes that open a child frame; their reported cost includes the gas forwarded to it. */
export const isCallFamilyOpcode = (op: string): boolean =>
  op === 'CALL' ||
  op === 'CALLCODE' ||
  op === 'DELEGATECALL' ||
  op === 'STATICCALL' ||
  op === 'CREATE' ||
  op === 'CREATE2';

/** Opcodes that end a frame unsuccessfully. */
export const isRevertOpcode = (op: string): boolean => op === 'REVERT' || op === 'INVALID';

/** Bytes of inline operand that follow the opcode in code; 0 for names outside the table. */
export const immediateBytesOf = (op: string): number => OPCODES_BY_NAME[op]?.immediateBytes ?? 0;
