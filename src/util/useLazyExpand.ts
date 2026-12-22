import { useCallback, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

type LazyExpand = {
  expanded: boolean;
  toggle: () => void;
  handleKeyDown: (event: KeyboardEvent) => void;
  claim: () => number;
  isCurrent: (token: number) => boolean;
};

export function useLazyExpand(
  identity: string,
  callbacks: {
    onFirstExpand?: () => boolean | void;
    onReset?: () => void;
  } = {},
): LazyExpand {
  const [expanded, setExpanded] = useState(false);
  const expandedRef = useRef(false);
  const latchedRef = useRef(false);
  const seqRef = useRef(0);
  const identityRef = useRef(identity);
  const firstExpandRef = useRef(callbacks.onFirstExpand);
  firstExpandRef.current = callbacks.onFirstExpand;
  const resetRef = useRef(callbacks.onReset);
  resetRef.current = callbacks.onReset;

  if (identityRef.current !== identity) {
    identityRef.current = identity;
    expandedRef.current = false;
    setExpanded(false);
    latchedRef.current = false;
    seqRef.current += 1;
    resetRef.current?.();
  }

  const toggle = useCallback(() => {
    const next = !expandedRef.current;
    expandedRef.current = next;
    setExpanded(next);
    if (next && !latchedRef.current) {
      latchedRef.current = firstExpandRef.current?.() !== false;
    }
  }, []);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggle();
      }
    },
    [toggle],
  );

  const claim = useCallback(() => {
    seqRef.current += 1;
    return seqRef.current;
  }, []);

  const isCurrent = useCallback((token: number) => seqRef.current === token, []);

  return { expanded, toggle, handleKeyDown, claim, isCurrent };
}
