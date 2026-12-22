import { and, count, desc, sql } from 'drizzle-orm';
import { db, sqlCountTotal } from '../database/init';
import { contractEvents } from '../database/schema';
import { buildEventFilterConditions, type EventQueryFilters } from './EventIndexingService';
import { csvTimestamp, escapeCsvField } from '../util/csv';

export const EXPORT_MAX_ROWS = 100_000;

export const getFilteredEventCount = async (
  chainId: number,
  address: `0x${string}`,
  filters: EventQueryFilters,
): Promise<number> => {
  const rows = await db
    .select({ value: count() })
    .from(contractEvents)
    .where(and(...buildEventFilterConditions(chainId, address, filters)));
  return sqlCountTotal(rows);
};

export const fetchFilteredEventsForExport = async (
  chainId: number,
  address: `0x${string}`,
  filters: EventQueryFilters,
) =>
  db
    .select({
      blockNumber: contractEvents.blockNumber,
      blockTimestamp: contractEvents.blockTimestamp,
      transactionHash: contractEvents.transactionHash,
      logIndex: contractEvents.logIndex,
      eventName: contractEvents.eventName,
      decodedArgs: contractEvents.decodedArgs,
      address: contractEvents.contractAddress,
      isFinalized: sql<boolean>`coalesce(${contractEvents.isFinalized}, false)`,
    })
    .from(contractEvents)
    .where(and(...buildEventFilterConditions(chainId, address, filters)))
    .orderBy(desc(contractEvents.blockNumber), desc(contractEvents.logIndex))
    .limit(EXPORT_MAX_ROWS);

export type CsvEventRow = {
  blockNumber: bigint | number;
  blockTimestamp: number | string | Date | null;
  transactionHash: string;
  logIndex: number;
  eventName: string | null;
  decodedArgs: string | null;
  address: string;
  isFinalized: boolean | null;
};

export const buildEventsCsv = (rows: readonly CsvEventRow[]): string => {
  const lines = [
    'block_number,block_timestamp,tx_hash,log_index,event_name,decoded_args,address,is_finalized',
  ];
  for (const row of rows) {
    lines.push(
      [
        row.blockNumber.toString(),
        csvTimestamp(row.blockTimestamp),
        row.transactionHash,
        row.logIndex.toString(),
        row.eventName ?? '',
        row.decodedArgs ?? '',
        row.address,
        row.isFinalized === null ? '' : row.isFinalized ? 'true' : 'false',
      ]
        .map(escapeCsvField)
        .join(','),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
};
