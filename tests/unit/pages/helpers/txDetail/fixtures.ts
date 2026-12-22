import { vi } from 'vitest';

export const TOKEN = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';
export const SENDER = '0x1111111111111111111111111111111111111111';
export const RECIPIENT = '0x2222222222222222222222222222222222222222';
export const TX_HASH = '0xtxhash0000000000000000000000000000000000000000000000000000000000';

// A settled query-hook result, as the page's service hooks surface it.
export const hookResult = (data: unknown, error?: unknown) =>
  ({ data, loading: false, error, refetch: vi.fn() }) as unknown as never;

// Logs arrive as plain untyped objects on the RPC transaction fixture.
const minedTx = () => ({
  hash: TX_HASH,
  blockNumber: '18000001',
  transactionIndex: 5,
  fromAddress: SENDER,
  toAddress: TOKEN,
  value: '0',
  gasLimit: '50000',
  gasUsed: '30000',
  gasPrice: '20000000000',
  nonce: 42,
  type: 2,
  status: 1,
  inputData: '0x',
  logs: [],
});

// Per-suite `makeTx(overrides)` over the mined fixture above: the suite's
// own defaults sit under the per-test overrides.
export const txFactory =
  (defaults: Record<string, unknown> = {}) =>
    (overrides: Record<string, unknown> = {}) =>
      ({ ...minedTx(), ...defaults, ...overrides }) as never;

// Hand-rolled ABI encoding of Error(string) — what `revert("…")` emits.
export const errorStringPayload = (reason: string): string => {
  const body = Array.from(new TextEncoder().encode(reason), b =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  const word = (n: number) => n.toString(16).padStart(64, '0');
  return `0x08c379a0${word(32)}${word(reason.length)}${body.padEnd(64, '0')}`;
};
