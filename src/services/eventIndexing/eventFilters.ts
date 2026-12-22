import { eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import { contractEvents } from '../../database/schema';

export type EventArgFilters = Record<string, string | number | boolean>;

export type EventTopicFilters = {
  topic0?: string;
  topic1?: string;
  topic2?: string;
  topic3?: string;
};

export type EventQueryFilters = {
  eventName?: string;
  fromBlock?: number;
  toBlock?: number;
  argFilters?: EventArgFilters;
  topics?: EventTopicFilters;
};

const JSON_PATH_SAFE_ARG_NAME = /^[A-Za-z0-9_$]+$/;

const NUMERIC_STRING = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

const argFilterCondition = (name: string, value: string | number | boolean): SQL => {
  const extracted = sql`json_extract_string(try_cast(${contractEvents.decodedArgs} as json), ${`$.${name}`})`;

  if (typeof value === 'boolean') {
    return sql`lower(${extracted}) = ${value ? 'true' : 'false'}`;
  }

  const arms: SQL[] = [sql`lower(${extracted}) = ${String(value).toLowerCase()}`];
  const numeric =
    typeof value === 'number' ? value : NUMERIC_STRING.test(value) ? Number(value) : undefined;
  if (numeric !== undefined && Number.isFinite(numeric)) {
    arms.push(sql`try_cast(${extracted} as double) = ${numeric}`);
  }
  return sql`(${sql.join(arms, sql` or `)})`;
};

export const buildEventFilterConditions = (
  chainId: number,
  address: `0x${string}`,
  filters: EventQueryFilters,
): SQL[] => {
  const conditions: SQL[] = [
    eq(contractEvents.chainId, chainId),
    eq(contractEvents.contractAddress, address),
  ];

  if (filters.eventName) {
    conditions.push(eq(contractEvents.eventName, filters.eventName));
  }
  if (filters.fromBlock !== undefined) {
    conditions.push(gte(contractEvents.blockNumber, BigInt(filters.fromBlock)));
  }
  if (filters.toBlock !== undefined) {
    conditions.push(lte(contractEvents.blockNumber, BigInt(filters.toBlock)));
  }

  for (const [name, value] of Object.entries(filters.argFilters ?? {})) {
    if (JSON_PATH_SAFE_ARG_NAME.test(name)) {
      conditions.push(argFilterCondition(name, value));
    }
  }

  const topicColumns = [
    ['topic0', contractEvents.topic0],
    ['topic1', contractEvents.topic1],
    ['topic2', contractEvents.topic2],
    ['topic3', contractEvents.topic3],
  ] as const;
  for (const [key, column] of topicColumns) {
    const topic = filters.topics?.[key];
    if (topic) {
      conditions.push(eq(column, topic.toLowerCase()));
    }
  }

  return conditions;
};
