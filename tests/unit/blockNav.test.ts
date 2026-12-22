import { describe, it, expect } from 'vitest';
import { computeBlockNav } from '@/views/Blocks/nav';

describe('computeBlockNav', () => {
  it('steps to both neighbors mid-chain under a known head', () => {
    expect(computeBlockNav(1, 5)).toEqual({ prev: 0, next: 2, nextUnknown: false });
    expect(computeBlockNav(3, 5)).toEqual({ prev: 2, next: 4, nextUnknown: false });
  });

  it('disables prev at genesis (block 0)', () => {
    expect(computeBlockNav(0, 5)).toEqual({ prev: null, next: 1, nextUnknown: false });
  });

  it('links next at head-1 but never at or beyond a known head', () => {
    expect(computeBlockNav(4, 5)).toEqual({ prev: 3, next: 5, nextUnknown: false });
    expect(computeBlockNav(5, 5)).toEqual({ prev: 4, next: null, nextUnknown: false });
    expect(computeBlockNav(6, 5)).toEqual({ prev: 5, next: null, nextUnknown: false });
  });

  it('disables next on a chain whose head is genesis itself', () => {
    expect(computeBlockNav(0, 0)).toEqual({ prev: null, next: null, nextUnknown: false });
  });

  it('offers a candidate next flagged unknown when the head is unknown', () => {
    expect(computeBlockNav(123, null)).toEqual({
      prev: 122,
      next: 124,
      nextUnknown: true,
    });
    expect(computeBlockNav(0, null)).toEqual({ prev: null, next: 1, nextUnknown: true });
  });
});
