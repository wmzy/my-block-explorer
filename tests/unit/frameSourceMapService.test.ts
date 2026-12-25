import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));

vi.mock('@/util/http', () => ({
  get: getMock,
  longRunningApi: {},
}));

import {
  fetchFrameSourceMap,
  FRAME_SOURCE_MAP_BUDGET_MS,
} from '@/services/contractSourceMap';
import { TimeoutError } from '@/util/withTimeout';

const CHAIN_ID = 31337;
const ADDRESS = '0x1111111111111111111111111111111111111111';

const response = (contractSource: Record<string, unknown>): unknown => ({
  chainId: CHAIN_ID,
  contractSource,
});

const storedMap = {
  runtime: '0:12:1:-:0',
  creation: '0:20:1:-:0',
  sourceIds: { 'src/C.sol': 0, 'lib/L.sol': 1 },
};

beforeEach(() => {
  getMock.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('fetchFrameSourceMap', () => {
  it('loads the runtime source map and source files from the contract source API', async () => {
    getMock.mockResolvedValue(
      response({
        sourceMap: storedMap,
        sourceCode: 'contract C {}',
        sourceFiles: [
          { filename: 'src/C.sol', content: 'contract C {}' },
          { filename: 'lib/L.sol', content: 'library L {}' },
        ],
      }),
    );

    const data = await fetchFrameSourceMap(CHAIN_ID, ADDRESS, 'runtime');

    expect(getMock).toHaveBeenCalledWith(
      `/api/chains/${CHAIN_ID}/contracts/${ADDRESS}/source`,
      undefined,
      {},
    );
    expect(data).toEqual({
      sourceMap: storedMap.runtime,
      sourceIds: storedMap.sourceIds,
      sources: { 'src/C.sol': 'contract C {}', 'lib/L.sol': 'library L {}' },
    });
  });

  it('selects the creation map and falls back to sourceCode for a single source id', async () => {
    const creationAddress = '0x1111111111111111111111111111111111111112';
    getMock.mockResolvedValue(
      response({
        sourceMap: { creation: '0:8:0:-:0', sourceIds: { 'C.sol': 0 } },
        sourceCode: 'contract C {\n  uint256 x;\n}\n',
      }),
    );
    const data = await fetchFrameSourceMap(CHAIN_ID, creationAddress, 'creation');
    expect(data).toEqual({
      sourceMap: '0:8:0:-:0',
      sourceIds: { 'C.sol': 0 },
      sources: { 'C.sol': 'contract C {\n  uint256 x;\n}\n' },
    });

    const absentKind = await fetchFrameSourceMap(CHAIN_ID, creationAddress, 'runtime');
    expect(absentKind).toBeNull();
  });

  it('returns null for an unverified contract, a malformed response or missing source text', async () => {
    const addresses = [
      '0x1111111111111111111111111111111111111121',
      '0x1111111111111111111111111111111111111122',
      '0x1111111111111111111111111111111111111123',
      '0x1111111111111111111111111111111111111124',
    ];
    getMock.mockResolvedValueOnce(response({ sourceMap: undefined, sourceCode: '' }));
    await expect(fetchFrameSourceMap(CHAIN_ID, addresses[0], 'runtime')).resolves.toBeNull();

    getMock.mockResolvedValueOnce({
      contractSource: { sourceMap: { runtime: '0:1:0', sourceIds: {} } },
    });
    await expect(fetchFrameSourceMap(CHAIN_ID, addresses[1], 'runtime')).resolves.toBeNull();

    getMock.mockResolvedValueOnce(
      response({
        sourceMap: { runtime: '0:1:0', sourceIds: { 'A.sol': 0, 'B.sol': 1 } },
        sourceCode: '',
      }),
    );
    await expect(fetchFrameSourceMap(CHAIN_ID, addresses[2], 'runtime')).resolves.toBeNull();

    getMock.mockResolvedValueOnce('not an object');
    await expect(fetchFrameSourceMap(CHAIN_ID, addresses[3], 'runtime')).resolves.toBeNull();
  });

  it('caches settled results including null, and retries after a failure', async () => {
    const cachedAddress = '0x2222222222222222222222222222222222222222';
    getMock.mockResolvedValueOnce(
      response({ sourceMap: { runtime: '0:1:0', sourceIds: { 'A.sol': 0 } }, sourceCode: 'A' }),
    );
    await fetchFrameSourceMap(CHAIN_ID, cachedAddress, 'runtime');
    await fetchFrameSourceMap(CHAIN_ID, cachedAddress, 'runtime');
    expect(getMock).toHaveBeenCalledTimes(1);

    const nullAddress = '0x3333333333333333333333333333333333333333';
    getMock.mockResolvedValueOnce(response({ sourceCode: '' }));
    await fetchFrameSourceMap(CHAIN_ID, nullAddress, 'runtime');
    await fetchFrameSourceMap(CHAIN_ID, nullAddress, 'runtime');
    expect(getMock).toHaveBeenCalledTimes(2);

    const failingAddress = '0x4444444444444444444444444444444444444444';
    getMock.mockRejectedValueOnce(new Error('network down'));
    getMock.mockResolvedValueOnce(
      response({ sourceMap: { runtime: '0:1:0', sourceIds: { 'A.sol': 0 } }, sourceCode: 'A' }),
    );
    await expect(fetchFrameSourceMap(CHAIN_ID, failingAddress, 'runtime')).rejects.toThrow(
      'network down',
    );
    await expect(fetchFrameSourceMap(CHAIN_ID, failingAddress, 'runtime')).resolves.toMatchObject({
      sourceMap: '0:1:0',
    });
    expect(getMock).toHaveBeenCalledTimes(4);
  });

  it('times out a hanging backend at the explicit budget', async () => {
    vi.useFakeTimers();
    const pendingAddress = '0x5555555555555555555555555555555555555555';
    getMock.mockReturnValue(new Promise(() => {}));

    const pending = fetchFrameSourceMap(CHAIN_ID, pendingAddress, 'runtime');
    await vi.advanceTimersByTimeAsync(FRAME_SOURCE_MAP_BUDGET_MS);
    await expect(pending).rejects.toBeInstanceOf(TimeoutError);
    expect(FRAME_SOURCE_MAP_BUDGET_MS).toBe(20_000);
  });
});
