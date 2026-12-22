import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { EventFilterPanel } from '@/components/events/EventFilterPanel';
import { searchChains, ensureBuiltInChainsLoaded } from '@/config/chains';
import { parseStrictInteger } from '@/util/validation';

describe('parseStrictInteger (the shared strict parser)', () => {
  it('rejects the inputs parseInt silently accepted', () => {
    expect(parseStrictInteger('1e5')).toBeNull();
    expect(parseStrictInteger('0x10')).toBeNull();
    expect(parseStrictInteger(' 7')).toBeNull();
    expect(parseStrictInteger('20abc')).toBeNull();
    expect(parseStrictInteger('1.9')).toBeNull();
    expect(parseStrictInteger('12 34')).toBeNull();
    expect(parseStrictInteger('-5')).toBeNull();
    expect(parseStrictInteger('')).toBeNull();
    expect(parseStrictInteger('abc')).toBeNull();
  });

  it('accepts plain decimal integers only', () => {
    expect(parseStrictInteger('0')).toBe(0);
    expect(parseStrictInteger('7')).toBe(7);
    expect(parseStrictInteger('20000000')).toBe(20_000_000);
    expect(parseStrictInteger(42)).toBe(42);
  });

  it('rejects integers beyond exact float precision', () => {
    expect(parseStrictInteger('9007199254740993')).toBeNull();
  });
});

describe('EventFilterPanel block bounds', () => {
  const renderPanel = (onFiltersChange: (filters: unknown) => void) =>
    render(
      <EventFilterPanel
        abiEvents={[]}
        initialFilters={{}}
        onApply={vi.fn()}
        onFiltersChange={onFiltersChange as never}
      />,
    );

  it('does not prefix-parse a typed From Block into a filter', () => {
    const onFiltersChange = vi.fn();
    renderPanel(onFiltersChange);

    fireEvent.change(screen.getByPlaceholderText('Start block'), { target: { value: '1e5' } });

    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ fromBlock: undefined }),
    );
  });

  it('does not prefix-parse a typed To Block into a filter', () => {
    const onFiltersChange = vi.fn();
    renderPanel(onFiltersChange);

    fireEvent.change(screen.getByPlaceholderText('End block'), { target: { value: '1e5' } });

    expect(onFiltersChange).toHaveBeenCalledWith(expect.objectContaining({ toBlock: undefined }));
  });

  it('keeps a real numeric From Block', () => {
    const onFiltersChange = vi.fn();
    renderPanel(onFiltersChange);

    fireEvent.change(screen.getByPlaceholderText('Start block'), { target: { value: '100000' } });

    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ fromBlock: 100_000 }),
    );
  });

  it('treats block 0 as a real bound, not an absent one', () => {
    const onFiltersChange = vi.fn();
    renderPanel(onFiltersChange);

    fireEvent.change(screen.getByPlaceholderText('Start block'), { target: { value: '0' } });

    expect(onFiltersChange).toHaveBeenCalledWith(expect.objectContaining({ fromBlock: 0 }));
  });
});

describe('chain search numeric query', () => {
  beforeAll(async () => {
    await ensureBuiltInChainsLoaded();
  });

  it('does not treat a hex-typed query as the decimal chain id it parses to', () => {
    const results = searchChains('0x89');
    expect(results[0]?.id).not.toBe(137);
  });

  it('does not treat scientific notation as a chain id', () => {
    expect(searchChains('1e5').every(chain => chain.id !== 100_000)).toBe(true);
  });

  it('still exact-matches a real chain id typed as digits', () => {
    expect(searchChains('137')[0]?.id).toBe(137);
  });

  it('keeps the substring tier: a partial id still finds the chain', () => {
    expect(searchChains('1337')[0]?.id).toBe(1337);
  });
});
