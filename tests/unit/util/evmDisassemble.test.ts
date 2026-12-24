import { describe, expect, it } from 'vitest';

import { disassembleBytecode, type DisassemblyInstruction } from '@/util/evmDisassemble';
import { OPCODES_BY_CODE } from '@/util/evmOpcodes';

const STOP: DisassemblyInstruction = {
  pc: 0,
  opcode: 0x00,
  op: 'STOP',
  immediate: null,
  size: 1,
  category: 'control',
  description: 'Halt execution successfully.',
  truncated: false,
};

const PUSH2: Omit<DisassemblyInstruction, 'pc'> = {
  opcode: 0x61,
  op: 'PUSH2',
  immediate: '0x1234',
  size: 3,
  category: 'push',
  description: 'Push a 2-byte constant onto the stack.',
  truncated: false,
};

const row = (instruction: DisassemblyInstruction) => [
  instruction.pc,
  instruction.opcode,
  instruction.op,
  instruction.immediate,
  instruction.size,
  instruction.category,
  instruction.truncated,
];

describe('disassembleBytecode', () => {
  it('decodes a single STOP', () => {
    expect(disassembleBytecode('0x00')).toEqual([STOP]);
  });

  it('gives PUSH0 no immediate', () => {
    expect(disassembleBytecode('0x5f')).toEqual([
      {
        pc: 0,
        opcode: 0x5f,
        op: 'PUSH0',
        immediate: null,
        size: 1,
        category: 'push',
        description: 'Push the constant 0 onto the stack.',
        truncated: false,
      },
    ]);
  });

  it('reads PUSH immediates and advances the pc by the instruction size', () => {
    const code = `0x7f${'ab'.repeat(32)}608061123400`;
    expect(disassembleBytecode(code).map(row)).toEqual([
      [0, 0x7f, 'PUSH32', `0x${'ab'.repeat(32)}`, 33, 'push', false],
      [33, 0x60, 'PUSH1', '0x80', 2, 'push', false],
      [35, 0x61, 'PUSH2', '0x1234', 3, 'push', false],
      [38, 0x00, 'STOP', null, 1, 'control', false],
    ]);
    expect(disassembleBytecode('0x611234')[0]).toEqual({ pc: 0, ...PUSH2 });
  });

  it('lowercases immediates and accepts bare or whitespace-padded hex', () => {
    expect(disassembleBytecode('0x61ABCD')[0]).toEqual({ pc: 0, ...PUSH2, immediate: '0xabcd' });
    expect(disassembleBytecode(' 61abcd\n')).toEqual(disassembleBytecode('0x61abcd'));
    expect(disassembleBytecode('\t0x5f ')).toEqual(disassembleBytecode('0x5f'));
  });

  it('marks an undefined byte as INVALID, unlike the INVALID instruction', () => {
    expect(
      disassembleBytecode('0x0cfe').map(instruction => [
        instruction.op,
        instruction.category,
        instruction.description,
      ]),
    ).toEqual([
      ['INVALID', 'other', 'Undefined opcode.'],
      ['INVALID', 'control', 'Undefined instruction; consumes all gas.'],
    ]);
    expect(disassembleBytecode('0x0c')).toEqual([
      {
        pc: 0,
        opcode: 0x0c,
        op: 'INVALID',
        immediate: null,
        size: 1,
        category: 'other',
        description: 'Undefined opcode.',
        truncated: false,
      },
    ]);
  });

  it('keeps a PUSH whose immediate runs past the end of the code, marked truncated', () => {
    expect(disassembleBytecode('0x006101')).toEqual([
      STOP,
      { pc: 1, ...PUSH2, immediate: '0x01', size: 2, truncated: true },
    ]);
    expect(disassembleBytecode('0x61').map(row)).toEqual([
      [0, 0x61, 'PUSH2', '0x', 1, 'push', true],
    ]);
    expect(disassembleBytecode('0x7faabbcc').map(row)).toEqual([
      [0, 0x7f, 'PUSH32', '0xaabbcc', 4, 'push', true],
    ]);
  });

  it('returns an empty list for empty, odd-length or non-hex input', () => {
    const rejected = [
      '',
      '  ',
      '0x',
      '0X',
      '0x0',
      '0x123',
      'zz',
      '0xzz',
      '0x12 34',
      '0x0x12',
      'bytecode',
    ];
    for (const input of rejected) {
      expect(disassembleBytecode(input), JSON.stringify(input)).toEqual([]);
    }
  });

  it('does not decode immediate bytes as opcodes', () => {
    expect(disassembleBytecode('0x6000').map(row)).toEqual([
      [0, 0x60, 'PUSH1', '0x00', 2, 'push', false],
    ]);
    expect(
      disassembleBytecode(`0x7f${'5b'.repeat(32)}5b`).map(instruction => [
        instruction.pc,
        instruction.op,
      ]),
    ).toEqual([
      [0, 'PUSH32'],
      [33, 'JUMPDEST'],
    ]);
  });

  it('decodes a contract prologue with categories and descriptions', () => {
    // PUSH1 0x80 PUSH1 0x40 MSTORE CALLVALUE DUP1 ISZERO PUSH1 0x0f JUMPI INVALID JUMPDEST
    expect(
      disassembleBytecode('0x6080604052348015600f57fe5b').map(instruction => [
        instruction.pc,
        instruction.op,
        instruction.category,
        instruction.description,
      ]),
    ).toEqual([
      [0, 'PUSH1', 'push', 'Push a 1-byte constant onto the stack.'],
      [2, 'PUSH1', 'push', 'Push a 1-byte constant onto the stack.'],
      [4, 'MSTORE', 'memory', 'Write a 32-byte word to memory.'],
      [5, 'CALLVALUE', 'environment', 'Value sent with the call (msg.value).'],
      [6, 'DUP1', 'dup', 'Duplicate the 1st stack item.'],
      [7, 'ISZERO', 'comparison', 'Test for zero.'],
      [8, 'PUSH1', 'push', 'Push a 1-byte constant onto the stack.'],
      [10, 'JUMPI', 'control', 'Conditionally jump to a JUMPDEST.'],
      [11, 'INVALID', 'control', 'Undefined instruction; consumes all gas.'],
      [12, 'JUMPDEST', 'control', 'Valid target of a jump.'],
    ]);
  });

  it('maps every opcode byte through the table', () => {
    for (let byte = 0; byte <= 0xff; byte += 1) {
      const info = OPCODES_BY_CODE.get(byte) ?? null;
      const immediateBytes = info?.immediateBytes ?? 0;
      expect(
        disassembleBytecode(byte.toString(16).padStart(2, '0')),
        `byte 0x${byte.toString(16)}`,
      ).toEqual([
        {
          pc: 0,
          opcode: byte,
          op: info?.name ?? 'INVALID',
          immediate: immediateBytes > 0 ? '0x' : null,
          size: 1,
          category: info?.category ?? 'other',
          description: info?.description ?? 'Undefined opcode.',
          truncated: immediateBytes > 0,
        },
      ]);
    }
  });
});
