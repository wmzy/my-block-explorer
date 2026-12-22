export type TestApp = { request: (req: Request) => Response | Promise<Response> };

export const BLOCK_FIXTURE = {
  number: 101n,
  hash: '0xabc0000000000000000000000000000000000000000000000000000000000def',
  parentHash: '0xparent0000000000000000000000000000000000000000000000000000000d',
  timestamp: 1690000000n,
  miner: '0x1234567890abcdef1234567890abcdef12345678',
  gasUsed: 15_000_000n,
  gasLimit: 30_000_000n,
  size: 45_678n,
  baseFeePerGas: 1_500_000_000n,
  transactions: [
    '0xtx100000000000000000000000000000000000000000000000000000000000001',
    '0xtx200000000000000000000000000000000000000000000000000000000000002',
  ],
};

export function createSseTestKit() {
  const disposers = new Set<() => Promise<unknown>>();

  const request = (app: TestApp, path: string, signal?: AbortSignal) => {
    const promise = Promise.resolve(app.request(new Request(`http://localhost${path}`, { signal })));
    void promise.then((response: Response) => disposers.add(() => response.body!.cancel()));
    return promise;
  };

  const startReading = (response: Response) => {
    const reader = response.body!.getReader();
    disposers.add(() => reader.cancel());
    const decoder = new TextDecoder();
    let text = '';
    const reading = (async () => {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
      }
    })().catch(() => undefined);
    return {
      text: () => text,
      finished: () => reading.then(() => text),
      cancel: () => reader.cancel(),
    };
  };

  const disposeAll = async () => {
    for (const dispose of disposers) {
      try {
        await dispose();
      } catch {
        continue;
      }
    }
    disposers.clear();
  };

  return { request, startReading, disposeAll };
}
