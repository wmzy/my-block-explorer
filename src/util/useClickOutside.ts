import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

type UseClickOutsideOptions = {
  enabled?: boolean;
};

export function useClickOutside(
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
  { enabled = true }: UseClickOutsideOptions = {},
): void {
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!enabled) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        onCloseRef.current();
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [ref, enabled]);
}
