export class TimeoutError extends Error {}

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
}

export async function withTimeoutOrNull<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  try {
    return await withTimeout(promise, ms, 'Timed operation');
  } catch (error) {
    if (error instanceof TimeoutError) return null;
    throw error;
  }
}

// On timeout, settle with `onTimeout()` instead of throwing; real errors still reject.
export async function withTimeoutFallback<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
  onTimeout: () => T,
): Promise<T> {
  try {
    return await withTimeout(promise, ms, label);
  } catch (error) {
    if (error instanceof TimeoutError) return onTimeout();
    throw error;
  }
}
