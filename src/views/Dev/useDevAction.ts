import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/util/errorHandler';
import { t } from '@/i18n';

type DevActionState = { busy: boolean; result: string | null; error: string | null };

export type DevAction = {
  busy: boolean;
  result: string | null;
  error: string | null;
  run: <T>(
    task: () => Promise<T>,
    describe: (value: T) => string,
    after?: (value: T) => void | Promise<void>,
  ) => Promise<boolean>;
};

const IDLE: DevActionState = { busy: false, result: null, error: null };

// One node action at a time per card. `run` reports the node's own answer (or its exact error
// message) in the card's feedback line and runs `after` only when the node accepted the call —
// a rejected call never triggers a refresh that would read as success.
export function useDevAction(): DevAction {
  const [state, setState] = useState<DevActionState>(IDLE);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = useCallback(
    async <T>(
      task: () => Promise<T>,
      describe: (value: T) => string,
      after?: (value: T) => void | Promise<void>,
    ): Promise<boolean> => {
      if (inFlight.current) return false;
      inFlight.current = true;
      setState({ busy: true, result: null, error: null });
      try {
        const value = await task();
        if (mounted.current) setState({ busy: false, result: describe(value), error: null });
        if (after !== undefined && mounted.current) await after(value);
        return true;
      } catch (error) {
        if (mounted.current) {
          setState({
            busy: false,
            result: null,
            error: errorMessage(error, t('common.unknownError')),
          });
        }
        return false;
      } finally {
        inFlight.current = false;
      }
    },
    [],
  );
  return { busy: state.busy, result: state.result, error: state.error, run };
}
