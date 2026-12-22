import { describe, it, expect } from 'vitest';
import { encodeEventTopics, type Address } from 'viem';
import {
  createApprovalScanService,
  MAX_APPROVAL_HISTORY_EVENTS,
  type ApprovalScanClient,
  type ScanLog,
} from '@/services/ApprovalScanService';
import {
  erc20Log,
  erc721Log,
  erc1155Log,
  topicAddress,
  txHashOf,
} from './helpers/approvalLogs';

const OWNER = '0xAbC1111111111111111111111111111111111111' as Address;
const SPENDER_A = '0xDeF2222222222222222222222222222222222222' as Address;
const OPERATOR_B = '0x3333333333333333333333333333333333333333' as Address;
const TOKEN_NFT = '0xAaBbCcDdEeFf00112233445566778899aAbBcCdD' as Address;
const TOKEN_20 = '0xB0B0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0' as Address;

type HarnessOptions = {
  logs?: ScanLog[];
};

const makeHarness = (options: HarnessOptions = {}) => {
  const client: ApprovalScanClient = {
    getBlockNumber: async () => 10_000n,
    getLogs: async args => {
      const topic0 = encodeEventTopics({ abi: [args.event], eventName: args.event.name })[0];
      return (options.logs ?? []).filter(
        log =>
          log.topics[0] === topic0 &&
          (args.args?.owner === undefined || log.topics[1] === topicAddress(args.args.owner)) &&
          log.blockNumber !== null &&
          log.blockNumber >= args.fromBlock &&
          log.blockNumber <= args.toBlock,
      );
    },
    multicall: async args => args.contracts.map(() => ({ status: 'success' as const, result: 1n })),
  };

  const service = createApprovalScanService({
    rpcManager: { getClient: async () => client },
    now: () => 0,
    maxScanCalls: 1_000_000,
  });

  return { service };
};

describe('ApprovalScanService - history events', () => {
  it('projects each swept log with its kind, event name and lowercase parties', async () => {
    const { service } = makeHarness({
      logs: [
        erc20Log(TOKEN_20, OWNER, SPENDER_A, 1_500_000_000_000_000_000n, 30, 0),
        erc721Log(TOKEN_NFT, OWNER, SPENDER_A, 7n, 20, 1),
        erc1155Log(TOKEN_NFT, OWNER, OPERATOR_B, true, 10, 2),
      ],
    });

    const result = await service.getApprovals(1, OWNER);

    expect(result.history).toHaveLength(3);
    expect(result.history.map(event => [event.kind, event.approvalEvent])).toEqual([
      ['erc20', 'Approval'],
      ['erc721', 'Approval'],
      ['erc1155', 'ApprovalForAll'],
    ]);
    expect(result.history[0]).toEqual({
      kind: 'erc20',
      approvalEvent: 'Approval',
      token: TOKEN_20.toLowerCase(),
      owner: OWNER.toLowerCase(),
      spender: SPENDER_A.toLowerCase(),
      blockNumber: 30,
      txHash: txHashOf(30),
      value: '1500000000000000000',
    });
    expect(result.history[1]?.token).toBe(TOKEN_NFT.toLowerCase());
    expect(result.history[2]?.spender).toBe(OPERATOR_B.toLowerCase());
  });

  it('orders newest-first by (block, logIndex) — across the two interleaved queries', async () => {
    const { service } = makeHarness({
      logs: [
        erc1155Log(TOKEN_NFT, OWNER, OPERATOR_B, true, 40, 0),
        erc20Log(TOKEN_20, OWNER, SPENDER_A, 5n, 40, 3),
        erc721Log(TOKEN_NFT, OWNER, SPENDER_A, 9n, 40, 1),
        erc20Log(TOKEN_20, OWNER, SPENDER_A, 6n, 5, 0),
        erc20Log(TOKEN_20, OWNER, SPENDER_A, 7n, 6_500, 0),
      ],
    });

    const result = await service.getApprovals(1, OWNER);

    expect(result.history.map(event => [event.blockNumber, event.kind])).toEqual([
      [6_500, 'erc20'],
      [40, 'erc20'],
      [40, 'erc721'],
      [40, 'erc1155'],
      [5, 'erc20'],
    ]);
  });

  it('caps the timeline at 200 newest events and flags the truncation honestly', async () => {
    expect(MAX_APPROVAL_HISTORY_EVENTS).toBe(200);
    const logs: ScanLog[] = [];
    for (let i = 0; i < 230; i += 1) {
      logs.push(erc20Log(TOKEN_20, OWNER, SPENDER_A, BigInt(i + 1), i + 1, i));
    }
    const { service } = makeHarness({ logs });

    const result = await service.getApprovals(1, OWNER);

    expect(result.pairCount).toBe(1);
    expect(result.history).toHaveLength(200);
    expect(result.historyTruncated).toBe(true);
    expect(result.history[0]?.blockNumber).toBe(230);
    expect(result.history[0]?.value).toBe('230');
    expect(result.history.at(-1)?.blockNumber).toBe(31);
    const small = await makeHarness({ logs: logs.slice(0, 12) }).service.getApprovals(1, OWNER);
    expect(small.history).toHaveLength(12);
    expect(small.historyTruncated).toBe(false);
  });

  it('carries value only for ERC-20 — null for the NFT kinds, and never a guessed amount', async () => {
    const { service } = makeHarness({
      logs: [
        erc20Log(TOKEN_20, OWNER, SPENDER_A, 0n, 30, 0),
        erc721Log(TOKEN_NFT, OWNER, SPENDER_A, 7n, 20, 0),
        erc1155Log(TOKEN_NFT, OWNER, OPERATOR_B, true, 10, 0),
        {
          ...erc20Log(TOKEN_20, OWNER, OPERATOR_B, 1n, 5, 0),
          data: '0xdeadbeef',
        },
      ],
    });

    const result = await service.getApprovals(1, OWNER);

    expect(result.history.map(event => [event.kind, event.value])).toEqual([
      ['erc20', '0'],
      ['erc721', null],
      ['erc1155', null],
    ]);
  });

  it('excludes ApprovalForAll revocations — a false flag is never rendered as a grant', async () => {
    const { service } = makeHarness({
      logs: [
        erc1155Log(TOKEN_NFT, OWNER, OPERATOR_B, true, 30, 0),
        erc1155Log(TOKEN_NFT, OWNER, SPENDER_A, false, 20, 0),
      ],
    });

    const result = await service.getApprovals(1, OWNER);

    expect(result.pairCount).toBe(2);
    expect(result.history).toHaveLength(1);
    expect(result.history[0]?.spender).toBe(OPERATOR_B.toLowerCase());
  });

  it('serves the retained history from the scan cache unchanged', async () => {
    const { service } = makeHarness({
      logs: [erc20Log(TOKEN_20, OWNER, SPENDER_A, 42n, 30, 0)],
    });

    const first = await service.getApprovals(1, OWNER);
    const cached = await service.getApprovals(1, OWNER);

    expect(cached.history).toEqual(first.history);
    expect(cached.historyTruncated).toBe(false);
    expect(cached.history[0]?.value).toBe('42');
  });
});
