export async function runBoundedPool<TItem, TResult>(
  items: readonly TItem[],
  concurrency: number,
  worker: (item: TItem, index: number) => Promise<TResult>,
  options: {
    shouldStop?: () => boolean;
    onSettled?: (settled: number) => void;
  } = {},
): Promise<TResult[]> {
  const outcomes: TResult[] = new Array(items.length);
  let next = 0;
  let settled = 0;
  const workers = Array.from(
    { length: Math.max(1, Math.min(concurrency, items.length)) },
    async () => {
      for (;;) {
        if (options.shouldStop?.()) return;
        const index = next;
        next += 1;
        if (index >= items.length) return;
        outcomes[index] = await worker(items[index], index);
        settled += 1;
        options.onSettled?.(settled);
      }
    },
  );
  await Promise.all(workers);
  return outcomes;
}
