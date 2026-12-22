import { useCallback, useEffect, useRef, useState } from 'react';
import { useControl, type Control } from 'react-use-control';

export type SetSearchLike<S> = (
  next: S | ((prev: S) => S),
  opts?: { replace?: boolean },
) => unknown;

type UseDebouncedQueryParamOptions<S> = {
  debounceMs?: number;
  extraKeysToStrip?: readonly (keyof S & string)[];
};

type DebouncedQueryParamController = {
  value: string;
  setValue: (next: string) => void;
  commit: (next: string) => void;
  control: Control<string>;
};

export function useDebouncedQueryParam<S extends object>(
  key: keyof S & string,
  paramValue: string | undefined,
  setSearch: SetSearchLike<S>,
  options: UseDebouncedQueryParamOptions<S> = {},
): DebouncedQueryParamController {
  const { debounceMs = 300 } = options;
  const [value, setValue, control] = useControl(paramValue ?? '');
  const lastPushedRef = useRef<string | null>(null);
  const extrasRef = useRef(options.extraKeysToStrip ?? []);
  extrasRef.current = options.extraKeysToStrip ?? [];

  const commit = useCallback(
    (next: string) => {
      if ((paramValue ?? '') === next) return;
      lastPushedRef.current = next;
      void setSearch(
        prev => {
          const stripped = { ...prev } as unknown as Record<string, unknown>;
          delete stripped[key];
          for (const extra of extrasRef.current) delete stripped[extra];
          return (next === '' ? stripped : { ...stripped, [key]: next }) as unknown as S;
        },
        { replace: true },
      );
    },
    [key, paramValue, setSearch],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      commit(value.trim());
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [value, commit, debounceMs]);

  useEffect(() => {
    const urlValue = paramValue ?? '';
    if (lastPushedRef.current === urlValue) return;
    setValue(urlValue);
  }, [paramValue, setValue]);

  return { value, setValue, commit, control };
}

export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
