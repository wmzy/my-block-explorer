import { useCallback, useEffect, useRef, useState } from 'react';

import { copyText } from '@/util/clipboard';
import { t } from '@/i18n';

type CopyFeedbackState = 'idle' | 'ok' | 'fail';

type UseCopyFeedbackOptions = {
  resetMs?: number;
};

type CopyFeedback = {
  state: CopyFeedbackState;
  copy: (text: string, key?: string) => Promise<void>;
  reset: () => void;
  stateFor: (key: string) => CopyFeedbackState;
};

const DEFAULT_RESET_MS = 2000;

type Settled = { key: string | null; ok: boolean } | null;

export function useCopyFeedback({
  resetMs = DEFAULT_RESET_MS,
}: UseCopyFeedbackOptions = {}): CopyFeedback {
  const [settled, setSettled] = useState<Settled>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const seqRef = useRef(0);

  const apply = useCallback(
    (next: Settled) => {
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
      timerRef.current = undefined;
      setSettled(next);
      if (next !== null) {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = undefined;
          setSettled(null);
        }, resetMs);
      }
    },
    [resetMs],
  );

  useEffect(
    () => () => {
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const copy = useCallback(
    async (text: string, key?: string) => {
      const seq = ++seqRef.current;
      const ok = await copyText(text);
      if (seq !== seqRef.current) return;
      apply({ key: key ?? null, ok });
    },
    [apply],
  );

  const reset = useCallback(() => {
    seqRef.current += 1;
    apply(null);
  }, [apply]);

  const state: CopyFeedbackState = settled === null ? 'idle' : settled.ok ? 'ok' : 'fail';
  const stateFor = useCallback(
    (key: string): CopyFeedbackState =>
      settled !== null && settled.key === key ? (settled.ok ? 'ok' : 'fail') : 'idle',
    [settled],
  );

  return { state, copy, reset, stateFor };
}

export function useCopyLabel(state: CopyFeedbackState, idleLabel: string): string {
  if (state === 'ok') return t('common.copied');
  if (state === 'fail') return t('common.copyFailed');
  return idleLabel;
}
