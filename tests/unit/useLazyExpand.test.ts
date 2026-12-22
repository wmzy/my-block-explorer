import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useLazyExpand } from '@/util/useLazyExpand';

const keyDown = (key: string) =>
  ({ key, preventDefault: () => undefined } as unknown as Parameters<
    ReturnType<typeof useLazyExpand>['handleKeyDown']
  >[0]);

const renderMachine = (identity: string, callbacks: Parameters<typeof useLazyExpand>[1] = {}) =>
  renderHook(({ id }: { id: string }) => useLazyExpand(id, callbacks), {
    initialProps: { id: identity },
  });

describe('useLazyExpand', () => {
  it('starts collapsed and toggles through the keyboard affordance too', () => {
    const { result } = renderMachine('chain:1:tx-a');

    expect(result.current.expanded).toBe(false);
    act(() => result.current.toggle());
    expect(result.current.expanded).toBe(true);
    act(() => result.current.handleKeyDown(keyDown('Enter')));
    expect(result.current.expanded).toBe(false);
    act(() => result.current.handleKeyDown(keyDown(' ')));
    expect(result.current.expanded).toBe(true);
  });

  it('fires the fetch exactly ONCE per identity: later expands reuse the settled result', () => {
    const onFirstExpand = vi.fn();
    const { result } = renderMachine('chain:1:tx-a', { onFirstExpand });

    act(() => result.current.toggle());
    act(() => result.current.toggle());
    act(() => result.current.toggle());
    act(() => result.current.toggle());
    act(() => result.current.toggle());

    expect(onFirstExpand).toHaveBeenCalledTimes(1);
  });

  it('keeps the latch armed when onFirstExpand vetoes (nothing to fetch yet)', () => {
    const onFirstExpand = vi.fn(() => false);
    const { result } = renderMachine('chain:1:block-a', { onFirstExpand });

    act(() => result.current.toggle());
    expect(onFirstExpand).toHaveBeenCalledTimes(1);
    act(() => result.current.toggle());
    act(() => result.current.toggle());

    expect(onFirstExpand).toHaveBeenCalledTimes(2);
  });

  it('resets everything when the identity (route param) changes', () => {
    const onFirstExpand = vi.fn();
    const onReset = vi.fn();
    const { result, rerender } = renderMachine('chain:1:tx-a', { onFirstExpand, onReset });

    act(() => result.current.toggle());
    expect(result.current.expanded).toBe(true);
    expect(onFirstExpand).toHaveBeenCalledTimes(1);
    expect(onReset).not.toHaveBeenCalled();

    rerender({ id: 'chain:1:tx-b' });
    expect(result.current.expanded).toBe(false);
    expect(onReset).toHaveBeenCalledTimes(1);

    act(() => result.current.toggle());
    expect(onFirstExpand).toHaveBeenCalledTimes(2);
  });

  it('drops settles superseded by a later claim (Retry) or an identity change', () => {
    const { result, rerender } = renderMachine('chain:1:tx-a');

    const first = result.current.claim();
    expect(result.current.isCurrent(first)).toBe(true);

    const second = result.current.claim();
    expect(result.current.isCurrent(first)).toBe(false);
    expect(result.current.isCurrent(second)).toBe(true);

    rerender({ id: 'chain:1:tx-b' });
    expect(result.current.isCurrent(second)).toBe(false);
    const third = result.current.claim();
    expect(result.current.isCurrent(third)).toBe(true);
  });
});
