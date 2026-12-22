import { describe, it, expect } from 'vitest';
import { multiKeySort, type SortConfig } from '@/util/sorting-optimization';

const DESC_VALUE: SortConfig[] = [{ key: 'value', direction: 'desc', type: 'numeric' }];

type WeiRow = { value: string; id: number };

const SMALL = '10000000000000000000';
const LARGE = '10000000000000000050';

describe('numeric sort over wei-scale values', () => {
  it('orders two wei amounts that are distinct but equal as doubles', () => {
    const rows: WeiRow[] = [
      { value: SMALL, id: 0 },
      { value: LARGE, id: 1 },
    ];

    const { rows: sorted } = multiKeySort(rows, DESC_VALUE);

    expect(sorted[0].value).toBe(LARGE);
    expect(sorted[1].value).toBe(SMALL);
  });

  it('orders the same pair in ascending direction', () => {
    const rows: WeiRow[] = [
      { value: LARGE, id: 0 },
      { value: SMALL, id: 1 },
    ];

    const { rows: sorted } = multiKeySort(rows, [
      { key: 'value', direction: 'asc', type: 'numeric' },
    ]);

    expect(sorted[0].value).toBe(SMALL);
    expect(sorted[1].value).toBe(LARGE);
  });

  it('orders a realistic page of wei amounts exactly, not approximately', () => {
    const rows: WeiRow[] = Array.from({ length: 500 }, (_, i) => ({
      value: (10_000_000_000_000_000_000n + BigInt(i)).toString(),
      id: i,
    }));

    const { rows: sorted } = multiKeySort(rows, DESC_VALUE);

    const expected = [...rows]
      .map(r => BigInt(r.value))
      .sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
    expect(sorted.map(r => BigInt(r.value))).toEqual(expected);
  });

  it('still sorts ordinary small numbers correctly', () => {
    const rows = [{ value: '2' }, { value: '10' }, { value: '1' }];

    const { rows: sorted } = multiKeySort(rows, DESC_VALUE);

    expect(sorted.map(r => r.value)).toEqual(['10', '2', '1']);
  });

  it('handles negative and fractional numeric values without breaking the order', () => {
    const rows = [{ value: '-5' }, { value: '2.5' }, { value: '0' }];

    const { rows: sorted } = multiKeySort(rows, DESC_VALUE);

    expect(sorted.map(r => r.value)).toEqual(['2.5', '0', '-5']);
  });
});
