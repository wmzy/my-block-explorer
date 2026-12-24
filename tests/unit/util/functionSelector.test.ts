import { describe, expect, it } from 'vitest';

import type { ContractFunction } from '@/types/contractInteraction';
import { getFunctionSelector, normalizeFunctionSelector } from '@/util/functionSelector';

describe('functionSelector', () => {
  describe('normalizeFunctionSelector', () => {
    it('keeps a lowercase selector', () => {
      expect(normalizeFunctionSelector('0x70a08231')).toBe('0x70a08231');
    });

    it('lowercases the hex digits', () => {
      expect(normalizeFunctionSelector('0x70A08231')).toBe('0x70a08231');
    });

    it.each([
      '',
      '0x',
      '70a08231',
      '0X70a08231',
      '0x70a0823',
      '0x70a082311',
      '0x70a0823g',
      ' 0x70a08231',
      '0x70a08231 ',
    ])('rejects %j', selector => {
      expect(normalizeFunctionSelector(selector)).toBeNull();
    });
  });

  describe('getFunctionSelector', () => {
    it('returns correct selector for balanceOf(address)', () => {
      const func: ContractFunction = {
        name: 'balanceOf',
        type: 'function',
        inputs: [{ name: 'account', type: 'address' }],
        outputs: [{ name: '', type: 'address' }],
        stateMutability: 'view',
      };
      expect(getFunctionSelector(func)).toBe('0x70a08231');
    });

    it('returns correct selector for transfer(address,uint256)', () => {
      const func: ContractFunction = {
        name: 'transfer',
        type: 'function',
        inputs: [
          { name: 'to', type: 'address' },
          { name: 'amount', type: 'uint256' },
        ],
        outputs: [{ name: '', type: 'bool' }],
        stateMutability: 'nonpayable',
      };
      expect(getFunctionSelector(func)).toBe('0xa9059cbb');
    });

    it('returns correct selector for safeTransferFrom(address,address,uint256)', () => {
      const func: ContractFunction = {
        name: 'safeTransferFrom',
        type: 'function',
        inputs: [
          { name: 'from', type: 'address' },
          { name: 'to', type: 'address' },
          { name: 'tokenId', type: 'uint256' },
        ],
        outputs: [],
        stateMutability: 'nonpayable',
      };
      expect(getFunctionSelector(func)).toBe('0x42842e0e');
    });

    it('returns correct selector for owner()', () => {
      const func: ContractFunction = {
        name: 'owner',
        type: 'function',
        inputs: [],
        outputs: [{ name: '', type: 'address' }],
        stateMutability: 'view',
      };
      expect(getFunctionSelector(func)).toBe('0x8da5cb5b');
    });

    it('returns null for invalid function', () => {
      const func = {
        name: '',
        type: 'function',
        inputs: [{ name: 'account', type: 'address' }],
        outputs: [],
        stateMutability: 'view',
      } as ContractFunction;
      expect(getFunctionSelector(func)).toBeNull();
    });

    describe('with a recorded selector', () => {
      const balanceOf: ContractFunction = {
        name: 'balanceOf',
        type: 'function',
        inputs: [{ name: 'account', type: 'address' }],
        outputs: [{ name: '', type: 'uint256' }],
        stateMutability: 'view',
      };

      it('returns the recorded selector instead of hashing the placeholder name', () => {
        expect(
          getFunctionSelector({ ...balanceOf, name: 'guessed_0', selector: '0xdeadbeef' }),
        ).toBe('0xdeadbeef');
      });

      it('normalizes the recorded selector', () => {
        expect(getFunctionSelector({ ...balanceOf, selector: '0xDEADBEEF' })).toBe('0xdeadbeef');
      });

      it('returns null for a malformed recorded selector without hashing the name', () => {
        expect(getFunctionSelector({ ...balanceOf, selector: '0xdeadbee' })).toBeNull();
      });

      it('ignores an undefined selector', () => {
        expect(getFunctionSelector({ ...balanceOf, selector: undefined })).toBe('0x70a08231');
      });
    });
  });
});
