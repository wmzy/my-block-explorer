import { OPCODES_BY_CODE, type OpcodeCategory } from './evmOpcodes';

/** One instruction decoded from EVM bytecode. */
export type DisassemblyInstruction = {
  /** Byte offset in the code. */
  pc: number;
  /** Raw opcode byte (0..255). */
  opcode: number;
  /** Opcode name from the opcode table; `INVALID` for bytes outside it. */
  op: string;
  /** Operand bytes of PUSH instructions (lowercase `0x`-hex); null otherwise. */
  immediate: string | null;
  /** Bytes this instruction occupies in the code (1 + immediate bytes present). */
  size: number;
  category: OpcodeCategory;
  /** Opcode table description; `Undefined opcode.` for bytes outside the table. */
  description: string | null;
  /** True when a PUSH immediate is cut off by the end of the code. */
  truncated: boolean;
};

const UNDEFINED_DESCRIPTION = 'Undefined opcode.';

/** Whole hex bytes and nothing else: rejects odd lengths and stray characters. */
const BYTE_HEX = /^(?:[0-9a-fA-F]{2})*$/;

/**
 * Disassemble EVM bytecode hex (`0x`-prefixed or bare; non-hex input yields an
 * empty list). A PUSH whose immediate runs past the end of the code still
 * yields one instruction with the bytes that are present and `truncated: true`.
 */
export function disassembleBytecode(codeHex: string): DisassemblyInstruction[] {
  const text = codeHex.trim();
  const hex = text.slice(0, 2).toLowerCase() === '0x' ? text.slice(2) : text;
  if (!BYTE_HEX.test(hex)) return [];

  const byteCount = hex.length / 2;
  const instructions: DisassemblyInstruction[] = [];
  let pc = 0;
  while (pc < byteCount) {
    const opcode = Number.parseInt(hex.slice(pc * 2, pc * 2 + 2), 16);
    const info = OPCODES_BY_CODE.get(opcode);
    const immediateBytes = info?.immediateBytes ?? 0;
    const taken = Math.min(immediateBytes, byteCount - pc - 1);
    instructions.push({
      pc,
      opcode,
      op: info?.name ?? 'INVALID',
      immediate:
        immediateBytes > 0
          ? `0x${hex.slice(pc * 2 + 2, (pc + 1 + taken) * 2).toLowerCase()}`
          : null,
      size: 1 + taken,
      category: info?.category ?? 'other',
      description: info?.description ?? UNDEFINED_DESCRIPTION,
      truncated: taken < immediateBytes,
    });
    pc += 1 + taken;
  }
  return instructions;
}
