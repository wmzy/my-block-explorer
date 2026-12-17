import { eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import { contractEvents } from '../../database/schema';

// ============================================
// Event query filtering (shared by list, count, and CSV export)
// ============================================

/** Decoded-arg filter values: JSON scalars only. */
export type EventArgFilters = Record<string, string | number | boolean>;

/** Exact-match raw topic filters; hex values compare case-insensitively. */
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

// Arg names addressable as a DuckDB JSON path: Solidity identifiers plus the
// positional digit keys viem produces for unnamed indexed params. Anything
// else could alter path semantics, so such names are skipped.
const JSON_PATH_SAFE_ARG_NAME = /^[A-Za-z0-9_$]+$/;

const NUMERIC_STRING = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/**
 * decoded_args is a JSON text column whose values the indexer stores as JSON
 * strings (see decodeLogs: bigint -> decimal string, everything else ->
 * String(v)). Per-entry semantics (entries AND-combine):
 * - string/boolean value: exact, case-insensitive comparison of the extracted
 *   JSON string ("true"/"false" covers booleans);
 * - numeric value (or numeric string): the exact string form OR the numeric
 *   cast (try_cast(extracted as double) = value), so {"value": 1000} (JSON
 *   number) and {"value": "1000"} (string) both match filter 1000 and "1000".
 *   The numeric arm is double precision; beyond 2^53 only the string arm
 *   matches exactly.
 * try_cast(decoded_args as json) keeps NULL/invalid-JSON rows non-matching
 * instead of erroring. The JSON path is a bound parameter, never interpolated.
 */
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

/**
 * Build the WHERE conditions shared by the events list, count, and CSV export
 * queries so all three agree on what a filter matches.
 */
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
