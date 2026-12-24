import { decodeAbiParameters, getAddress, parseAbiParameters, type Hex } from 'viem';

export type DecodedTokenTransfer =
  | { kind: 'erc20'; token: string; from: string; to: string; value: string }
  | { kind: 'erc721'; token: string; from: string; to: string; tokenId: string }
  | { kind: 'erc1155_single'; token: string; from: string; to: string; id: string; amount: string }
  | {
    kind: 'erc1155_batch';
    token: string;
    from: string;
    to: string;
    ids: string[];
    amounts: string[];
  };

export type TokenStandardId = 'erc20' | 'erc721' | 'erc1155';

type TransferLog = {
  address: string;
  topics: readonly string[];
  data: string;
};

const TRANSFER_TOPIC0 = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const TRANSFER_SINGLE_TOPIC0 = '0xc3d58168c5ae7397731d063d5bbf3d657854427343f4c083240f7aacaa2d0f62';
const TRANSFER_BATCH_TOPIC0 = '0x4a39dc06d4c0dbc64b70af90fd698a233a518aa5d07e595d983b8c0526c8f7fb';

/** First topics (`OR`) of every log the decoder understands: Transfer, TransferSingle, TransferBatch. */
export const TOKEN_TRANSFER_TOPIC0S: readonly string[] = [
  TRANSFER_TOPIC0,
  TRANSFER_SINGLE_TOPIC0,
  TRANSFER_BATCH_TOPIC0,
];

const UINT256_WORD = /^0x[0-9a-fA-F]{64}$/;
const UINT256_WORD_PAIR = /^0x[0-9a-fA-F]{128}$/;

export function transferStandardFromTopics(topics: readonly string[]): TokenStandardId | undefined {
  const topic0 = topics[0]?.toLowerCase();
  if (topic0 === undefined) return undefined;
  if (topic0 === TRANSFER_TOPIC0) {
    if (topics.length === 3) return 'erc20';
    if (topics.length === 4) return 'erc721';
    return undefined;
  }
  if (
    (topic0 === TRANSFER_SINGLE_TOPIC0 || topic0 === TRANSFER_BATCH_TOPIC0) &&
    topics.length === 4
  ) {
    return 'erc1155';
  }
  return undefined;
}

function topicAddress(topic: string): string {
  return getAddress(`0x${topic.slice(-40)}`);
}

function decodeUint256Word(hex: string): string {
  if (!UINT256_WORD.test(hex)) throw new Error('expected a single 32-byte ABI word');
  return BigInt(hex).toString();
}

function decodeUint256WordPair(hex: string): [string, string] {
  if (!UINT256_WORD_PAIR.test(hex)) throw new Error('expected two 32-byte ABI words');
  return [BigInt(hex.slice(0, 66)).toString(), BigInt(`0x${hex.slice(66)}`).toString()];
}

function decodeTransferLog(log: TransferLog): DecodedTokenTransfer | null {
  const topic0 = log.topics[0]?.toLowerCase();
  if (topic0 === undefined) return null;

  if (topic0 === TRANSFER_TOPIC0) {
    if (log.topics.length === 4) {
      return {
        kind: 'erc721',
        token: getAddress(log.address),
        from: topicAddress(log.topics[1]),
        to: topicAddress(log.topics[2]),
        tokenId: decodeUint256Word(log.topics[3]),
      };
    }
    if (log.topics.length === 3) {
      return {
        kind: 'erc20',
        token: getAddress(log.address),
        from: topicAddress(log.topics[1]),
        to: topicAddress(log.topics[2]),
        value: decodeUint256Word(log.data),
      };
    }
    return null;
  }

  if (topic0 === TRANSFER_SINGLE_TOPIC0) {
    if (log.topics.length !== 4) return null;
    const [id, amount] = decodeUint256WordPair(log.data);
    return {
      kind: 'erc1155_single',
      token: getAddress(log.address),
      from: topicAddress(log.topics[2]),
      to: topicAddress(log.topics[3]),
      id,
      amount,
    };
  }

  if (topic0 === TRANSFER_BATCH_TOPIC0) {
    if (log.topics.length !== 4) return null;
    const [ids, amounts] = decodeAbiParameters(
      parseAbiParameters('uint256[], uint256[]'),
      log.data as Hex,
    );
    if (ids.length !== amounts.length) throw new Error('ERC-1155 batch arrays disagree in length');
    return {
      kind: 'erc1155_batch',
      token: getAddress(log.address),
      from: topicAddress(log.topics[2]),
      to: topicAddress(log.topics[3]),
      ids: ids.map(id => id.toString()),
      amounts: amounts.map(amount => amount.toString()),
    };
  }

  return null;
}

export function decodeTokenTransfersFromLogs(
  logs: readonly { address: string; topics: readonly string[]; data: string }[],
): DecodedTokenTransfer[] {
  const transfers: DecodedTokenTransfer[] = [];
  for (const log of logs) {
    try {
      const decoded = decodeTransferLog(log);
      if (decoded !== null) transfers.push(decoded);
    } catch {
      // Malformed log — skip it; the remaining logs still decode.
    }
  }
  return transfers;
}
