import { useCallback, useEffect, useMemo, useRef } from 'react';

type GenerationGuard = {
  claim: () => number;
  isCurrent: (id: number) => boolean;
  invalidate: () => void;
};

export function useGenerationGuard(): GenerationGuard {
  const ref = useRef(0);
  const claim = useCallback(() => {
    ref.current += 1;
    return ref.current;
  }, []);
  const isCurrent = useCallback((id: number) => id === ref.current, []);
  useEffect(
    () => () => {
      ref.current += 1;
    },
    [],
  );
  const invalidate = useCallback(() => {
    ref.current += 1;
  }, []);
  return useMemo(() => ({ claim, isCurrent, invalidate }), [claim, isCurrent, invalidate]);
}
