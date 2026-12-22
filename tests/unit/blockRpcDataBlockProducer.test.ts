import { describe, it, expect } from 'vitest';

import { describeBlockProducer } from '@/util/blockRpcData';

const ZERO = `0x${'0'.repeat(40)}`;
const VALIDATOR = '0xAb5801a7D398351b8bE11C439e05C5B3259aeC9B';

describe('describeBlockProducer', () => {
  it('classifies the 40-zero address as unknown', () => {
    expect(describeBlockProducer(ZERO)).toEqual({ kind: 'unknown' });
  });

  it('classifies an empty string as unknown', () => {
    expect(describeBlockProducer('')).toEqual({ kind: 'unknown' });
  });

  it('classifies a real miner address as validator, preserving it verbatim', () => {
    expect(describeBlockProducer(VALIDATOR)).toEqual({
      kind: 'validator',
      address: VALIDATOR,
    });
  });

  it('trims surrounding whitespace before classifying', () => {
    expect(describeBlockProducer(`  ${VALIDATOR} `)).toEqual({
      kind: 'validator',
      address: VALIDATOR,
    });
    expect(describeBlockProducer(` ${ZERO}\n`)).toEqual({ kind: 'unknown' });
  });
});
