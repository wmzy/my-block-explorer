import { describe, it, expect } from 'vitest';
import { encodeEventTopics, erc20Abi, numberToHex, type Address } from 'viem';
import {
  classifyApprovalTopics,
  createApprovalScanService,
  type ApprovalLogsArgs,
  type ApprovalScanClient,
  type MulticallContractCall,
  type ScanLog,
} from '@/services/ApprovalScanService';
import {
  APPROVAL_TOPIC,
  APPROVAL_FOR_ALL_TOPIC,
  ERC721_APPROVAL_TOPIC,
  erc20Log,
  erc721Log,
  erc1155Log,
  topicAddress,
} from './helpers/approvalLogs';

const OWNER = '0xAbC1111111111111111111111111111111111111' as Address;
const SPENDER_A = '0xDeF2222222222222222222222222222222222222' as Address;
const OPERATOR_B = '0x3333333333333333333333333333333333333333' as Address;
const TOKEN_NFT = '0xAaBbCcDdEeFf00112233445566778899aAbBcCdD' as Address;
const TOKEN_20 = '0xB0B0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0' as Address;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

describe('classifyApprovalTopics - kind from (topic0, topic count)', () => {
  it('classifies the shared Approval topic0 by topic count: 3 = erc20, 4 = erc721', () => {
    const erc20 = classifyApprovalTopics([
      APPROVAL_TOPIC,
      topicAddress(OWNER),
      topicAddress(SPENDER_A),
    ]);
    expect(ERC721_APPROVAL_TOPIC).toBe(APPROVAL_TOPIC);
    const erc721 = classifyApprovalTopics([
      ERC721_APPROVAL_TOPIC,
      topicAddress(OWNER),
      topicAddress(SPENDER_A),
      numberToHex(4096n, { size: 32 }),
    ]);

    expect(erc20).toEqual({
      kind: 'erc20',
      owner: OWNER.toLowerCase(),
      spender: SPENDER_A.toLowerCase(),
    });
    expect(erc721).toEqual({
      kind: 'erc721',
      owner: OWNER.toLowerCase(),
      spender: SPENDER_A.toLowerCase(),
      tokenId: '4096',
    });
  });

  it('classifies ApprovalForAll by its own topic0 with 3 topics (operator in topic2)', () => {
    const classified = classifyApprovalTopics([
      APPROVAL_FOR_ALL_TOPIC,
      topicAddress(OWNER),
      topicAddress(OPERATOR_B),
    ]);
    expect(classified).toEqual({
      kind: 'erc1155',
      owner: OWNER.toLowerCase(),
      spender: OPERATOR_B.toLowerCase(),
    });
  });

  it('rejects wrong topic counts for each family', () => {
    expect(
      classifyApprovalTopics([
        APPROVAL_FOR_ALL_TOPIC,
        topicAddress(OWNER),
        topicAddress(OPERATOR_B),
        numberToHex(1n, { size: 32 }),
      ]),
    ).toBeNull();
    expect(
      classifyApprovalTopics([
        APPROVAL_TOPIC,
        topicAddress(OWNER),
        topicAddress(SPENDER_A),
        numberToHex(1n, { size: 32 }),
        numberToHex(2n, { size: 32 }),
      ]),
    ).toBeNull();
  });

  it('rejects foreign topic0 and malformed topic shapes without throwing', () => {
    const transferTopic = encodeEventTopics({ abi: erc20Abi, eventName: 'Transfer' })[0];
    expect(
      classifyApprovalTopics([transferTopic, topicAddress(OWNER), topicAddress(SPENDER_A)]),
    ).toBeNull();
    expect(classifyApprovalTopics(['0xdeadbeef'])).toBeNull();
    expect(classifyApprovalTopics([APPROVAL_TOPIC, '0x1234', topicAddress(SPENDER_A)])).toBeNull();
    expect(classifyApprovalTopics([APPROVAL_TOPIC])).toBeNull();
    expect(classifyApprovalTopics([])).toBeNull();
  });
});

type HarnessOptions = {
  logs?: ScanLog[];
  allowances?: Map<string, bigint | null>;
  approvedOf?: Map<string, Address | null>;
  operatorApproved?: Map<string, boolean | null>;
};

const makeHarness = (options: HarnessOptions = {}) => {
  const getLogsCalls: ApprovalLogsArgs[] = [];
  const multicallCalls: { contracts: readonly MulticallContractCall[] }[] = [];

  const client: ApprovalScanClient = {
    getBlockNumber: async () => 10_000n,
    getLogs: async args => {
      getLogsCalls.push(args);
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
    multicall: async args => {
      multicallCalls.push({ contracts: args.contracts });
      return args.contracts.map(contract => {
        if (contract.functionName === 'allowance') {
          const spender = String(contract.args[1] ?? '').toLowerCase();
          const value = options.allowances?.get(`${contract.address.toLowerCase()}:${spender}`);
          if (value === null) return { status: 'failure', error: new Error('reverted') };
          return { status: 'success', result: value ?? 1_000_000n };
        }
        if (contract.functionName === 'getApproved') {
          const tokenId = String(contract.args[0] ?? '');
          const value = options.approvedOf?.get(`${contract.address.toLowerCase()}:${tokenId}`);
          if (value === null) return { status: 'failure', error: new Error('reverted') };
          return { status: 'success', result: value ?? ZERO_ADDRESS };
        }
        const operator = String(contract.args[1] ?? '').toLowerCase();
        const value = options.operatorApproved?.get(
          `${contract.address.toLowerCase()}:${operator}`,
        );
        if (value === null) return { status: 'failure', error: new Error('reverted') };
        return { status: 'success', result: value ?? true };
      });
    },
  };

  const service = createApprovalScanService({
    rpcManager: { getClient: async () => client },
    now: () => 0,
    maxScanCalls: 1_000_000,
  });

  return { service, getLogsCalls, multicallCalls };
};

describe('ApprovalScanService - NFT kinds', () => {
  it('discovers erc1155 operator approvals and reads isApprovedForAll', async () => {
    const { service } = makeHarness({
      logs: [
        erc1155Log(TOKEN_NFT, OWNER, OPERATOR_B, true, 20, 0),
        erc1155Log(TOKEN_NFT, OPERATOR_B, OWNER, true, 25, 1),
      ],
      operatorApproved: new Map([[`${TOKEN_NFT.toLowerCase()}:${OPERATOR_B.toLowerCase()}`, true]]),
    });

    const result = await service.getApprovals(1, OWNER);

    expect(result.pairCount).toBe(1);
    expect(result.approvals).toEqual([
      {
        kind: 'erc1155',
        token: TOKEN_NFT.toLowerCase(),
        spender: OPERATOR_B.toLowerCase(),
        allowance: '1',
        isMax: true,
      },
    ]);
  });

  it('drops erc1155 rows whose isApprovedForAll reads false or reverts (pairCount keeps them)', async () => {
    const { service } = makeHarness({
      logs: [
        erc1155Log(TOKEN_NFT, OWNER, OPERATOR_B, true, 20, 0),
        erc1155Log(TOKEN_NFT, OWNER, SPENDER_A, true, 10, 1),
      ],
      operatorApproved: new Map<string, boolean | null>([
        [`${TOKEN_NFT.toLowerCase()}:${OPERATOR_B.toLowerCase()}`, false],
        [`${TOKEN_NFT.toLowerCase()}:${SPENDER_A.toLowerCase()}`, null],
      ]),
    });

    const result = await service.getApprovals(1, OWNER);

    expect(result.pairCount).toBe(2);
    expect(result.approvals).toEqual([]);
  });

  it('discovers erc721 (token, spender, tokenId) triples via getApproved', async () => {
    const { service } = makeHarness({
      logs: [
        erc721Log(TOKEN_NFT, OWNER, SPENDER_A, 7n, 30, 0),
        erc721Log(TOKEN_NFT, OWNER, SPENDER_A, 9n, 20, 1),
        erc721Log(TOKEN_NFT, OWNER, SPENDER_A, 7n, 5, 2),
      ],
      approvedOf: new Map<string, Address | null>([
        [`${TOKEN_NFT.toLowerCase()}:7`, SPENDER_A],
        [`${TOKEN_NFT.toLowerCase()}:9`, SPENDER_A],
      ]),
    });

    const result = await service.getApprovals(1, OWNER);

    expect(result.pairCount).toBe(2);
    expect(result.approvals).toEqual([
      {
        kind: 'erc721',
        token: TOKEN_NFT.toLowerCase(),
        spender: SPENDER_A.toLowerCase(),
        tokenId: '7',
        allowance: '1',
        isMax: false,
      },
      {
        kind: 'erc721',
        token: TOKEN_NFT.toLowerCase(),
        spender: SPENDER_A.toLowerCase(),
        tokenId: '9',
        allowance: '1',
        isMax: false,
      },
    ]);
  });

  it('drops erc721 rows whose getApproved no longer names the spender (or reverts)', async () => {
    const { service } = makeHarness({
      logs: [
        erc721Log(TOKEN_NFT, OWNER, SPENDER_A, 1n, 30, 0),
        erc721Log(TOKEN_NFT, OWNER, OPERATOR_B, 2n, 20, 1),
        erc721Log(TOKEN_NFT, OWNER, OPERATOR_B, 3n, 10, 2),
      ],
      approvedOf: new Map<string, Address | null>([
        [`${TOKEN_NFT.toLowerCase()}:1`, ZERO_ADDRESS],
        [`${TOKEN_NFT.toLowerCase()}:2`, OWNER],
        [`${TOKEN_NFT.toLowerCase()}:3`, null],
      ]),
    });

    const result = await service.getApprovals(1, OWNER);

    expect(result.pairCount).toBe(3);
    expect(result.approvals).toEqual([]);
  });

  it('scans all three kinds in one pass and batches mixed reads together, newest-first', async () => {
    const { service, getLogsCalls, multicallCalls } = makeHarness({
      logs: [
        erc20Log(TOKEN_20, OWNER, SPENDER_A, 1n, 10, 0),
        erc721Log(TOKEN_NFT, OWNER, SPENDER_A, 5n, 20, 1),
        erc1155Log(TOKEN_NFT, OWNER, OPERATOR_B, true, 30, 2),
        erc721Log(TOKEN_20, OWNER, SPENDER_A, 6n, 40, 3),
      ],
      approvedOf: new Map<string, Address | null>([
        [`${TOKEN_NFT.toLowerCase()}:5`, SPENDER_A],
        [`${TOKEN_20.toLowerCase()}:6`, SPENDER_A],
      ]),
    });

    const result = await service.getApprovals(1, OWNER);

    expect(result.pairCount).toBe(4);
    expect(result.truncated).toBe(false);
    const eventNames = new Set(getLogsCalls.map(call => call.event.name));
    expect(eventNames).toEqual(new Set(['Approval', 'ApprovalForAll']));
    expect(multicallCalls).toHaveLength(1);
    expect(multicallCalls[0]?.contracts.map(contract => contract.functionName)).toEqual([
      'getApproved',
      'isApprovedForAll',
      'getApproved',
      'allowance',
    ]);
    expect(result.approvals).toEqual([
      {
        kind: 'erc721',
        token: TOKEN_20.toLowerCase(),
        spender: SPENDER_A.toLowerCase(),
        tokenId: '6',
        allowance: '1',
        isMax: false,
      },
      {
        kind: 'erc1155',
        token: TOKEN_NFT.toLowerCase(),
        spender: OPERATOR_B.toLowerCase(),
        allowance: '1',
        isMax: true,
      },
      {
        kind: 'erc721',
        token: TOKEN_NFT.toLowerCase(),
        spender: SPENDER_A.toLowerCase(),
        tokenId: '5',
        allowance: '1',
        isMax: false,
      },
      {
        kind: 'erc20',
        token: TOKEN_20.toLowerCase(),
        spender: SPENDER_A.toLowerCase(),
        allowance: '1000000',
        isMax: false,
      },
    ]);
  });

  it('caps the reads across ALL kinds and reports the honest truncated totals', async () => {
    const tokenAt = (index: number): Address => `0x${index.toString(16).padStart(40, '0')}`;
    const logs: ScanLog[] = [];
    for (let i = 0; i < 65; i += 1) {
      const token = tokenAt(0x3000 + i);
      logs.push(erc20Log(token, OWNER, SPENDER_A, 1n, i + 1, i * 2));
      logs.push(erc1155Log(token, OWNER, OPERATOR_B, true, i + 1, i * 2 + 1));
    }
    const { service, multicallCalls } = makeHarness({ logs });

    const result = await service.getApprovals(1, OWNER);

    expect(result.pairCount).toBe(130);
    expect(result.truncated).toBe(true);
    expect(result.approvals).toHaveLength(100);
    expect(multicallCalls).toHaveLength(2);
    expect(multicallCalls[0]?.contracts).toHaveLength(50);
    expect(multicallCalls[1]?.contracts).toHaveLength(50);
  });
});
