// Chinese opcode descriptions for the frame disassembly inspector. Loaded lazily with
// the zh-CN catalog chunk; the English source table stays in util/evmOpcodes.ts.

const DESCRIPTIONS: Readonly<Record<string, string>> = {
  STOP: '成功停止执行。',
  ADD: '模 2^256 加法。',
  MUL: '模 2^256 乘法。',
  SUB: '模 2^256 减法。',
  DIV: '无符号整数除法。',
  SDIV: '有符号整数除法。',
  MOD: '无符号取余。',
  SMOD: '有符号取余。',
  ADDMOD: '模加法 (a + b) mod N。',
  MULMOD: '模乘法 (a * b) mod N。',
  EXP: '幂运算 a ** b。',
  SIGNEXTEND: '扩展二进制补码整数的符号位。',
  LT: '无符号小于。',
  GT: '无符号大于。',
  SLT: '有符号小于。',
  SGT: '有符号大于。',
  EQ: '相等比较。',
  ISZERO: '判断是否为零。',
  AND: '按位与。',
  OR: '按位或。',
  XOR: '按位异或。',
  NOT: '按位非。',
  BYTE: '读取 256 位字中的一个字节。',
  SHL: '逻辑左移。',
  SHR: '逻辑右移。',
  SAR: '算术右移。',
  KECCAK256: '计算内存范围的 Keccak-256 哈希。',
  ADDRESS: '当前执行合约的地址。',
  BALANCE: '账户余额。',
  ORIGIN: '交易发送者（tx.origin）。',
  CALLER: '调用者地址（msg.sender）。',
  CALLVALUE: '调用附带的价值（msg.value）。',
  CALLDATALOAD: '读取 calldata 中的一个 32 字节字。',
  CALLDATASIZE: 'calldata 的字节大小。',
  CALLDATACOPY: '将 calldata 复制到内存。',
  CODESIZE: '当前执行代码的字节大小。',
  CODECOPY: '将当前执行代码复制到内存。',
  GASPRICE: '交易的 gas 价格。',
  EXTCODESIZE: '账户的代码大小。',
  EXTCODECOPY: '将账户代码复制到内存。',
  RETURNDATASIZE: '上次调用返回数据的字节大小。',
  RETURNDATACOPY: '将上次调用的返回数据复制到内存。',
  EXTCODEHASH: '账户的代码哈希。',
  BLOCKHASH: '近期区块的哈希。',
  COINBASE: '当前区块的受益人地址。',
  TIMESTAMP: '当前区块的时间戳。',
  NUMBER: '当前区块的编号。',
  PREVRANDAO: '当前区块的 PrevRandao（合并前为 DIFFICULTY）。',
  GASLIMIT: '当前区块的 gas 上限。',
  CHAINID: '当前链的 id。',
  SELFBALANCE: '当前执行合约的余额。',
  BASEFEE: '当前区块的基础费用。',
  BLOBHASH: '交易中某个 blob 的哈希。',
  BLOBBASEFEE: '当前区块的 blob 基础费用。',
  POP: '丢弃栈顶项。',
  MLOAD: '从内存读取一个 32 字节字。',
  MSTORE: '向内存写入一个 32 字节字。',
  MSTORE8: '向内存写入一个字节。',
  SLOAD: '读取一个存储槽位。',
  SSTORE: '写入一个存储槽位。',
  JUMP: '跳转到 JUMPDEST。',
  JUMPI: '条件跳转到 JUMPDEST。',
  PC: '当前指令的程序计数器。',
  MSIZE: '内存的字节大小。',
  GAS: '当前帧剩余的 gas。',
  JUMPDEST: '有效的跳转目标。',
  TLOAD: '读取一个瞬态存储槽位。',
  TSTORE: '写入一个瞬态存储槽位。',
  MCOPY: '在内存内复制一段区间。',
  PUSH0: '将常量 0 压入栈。',
  CREATE: '从初始化代码部署新合约。',
  CALL: '带价值调用另一个账户。',
  CALLCODE: '在当前存储上下文中调用另一个账户的代码。',
  RETURN: '返回内存数据并成功停止。',
  DELEGATECALL: '在调用者上下文中调用另一个账户的代码。',
  CREATE2: '在确定性地址部署合约。',
  STATICCALL: '不改变状态地调用另一个账户。',
  REVERT: '带返回数据回滚，并退还剩余 gas。',
  INVALID: '未定义指令；消耗全部 gas。',
  SELFDESTRUCT: '将余额发送给账户并销毁合约。',
};

const PUSH_RE = /^PUSH([1-9]|[12][0-9]|3[0-2])$/;
const DUP_RE = /^DUP([1-9]|1[0-6])$/;
const SWAP_RE = /^SWAP([1-9]|1[0-6])$/;
const LOG_RE = /^LOG([0-4])$/;

export function describeOpcodeZh(op: string): string | null {
  const fixed = DESCRIPTIONS[op];
  if (fixed !== undefined) return fixed;
  const push = PUSH_RE.exec(op);
  if (push !== null) return `将 ${push[1]} 字节常量压入栈。`;
  const dup = DUP_RE.exec(op);
  if (dup !== null) return `复制第 ${dup[1]} 个栈项。`;
  const swap = SWAP_RE.exec(op);
  if (swap !== null) return `将栈顶项与第 ${Number(swap[1]) + 1} 个栈项交换。`;
  const log = LOG_RE.exec(op);
  if (log !== null) return `追加一条包含 ${log[1]} 个主题的日志记录。`;
  return null;
}
