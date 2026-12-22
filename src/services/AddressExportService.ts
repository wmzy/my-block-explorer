import { csvTimestamp, escapeCsvField } from '../util/csv';

export const ADDRESS_EXPORT_MAX_ROWS = 50_000;

export type CsvAddressTxRow = {
  hash: string;
  blockNumber: bigint | number;
  fromAddress: string;
  toAddress: string;
  value: string;
  timestamp: string | null;
  status?: number | string | null;
};

const csvStatus = (status: CsvAddressTxRow['status']): string => {
  if (status === undefined || status === null) return '';
  return String(status);
};

const CSV_HEADER = 'hash,block_number,from,to,value_wei,timestamp,status';

export function buildAddressTransactionsCsv(rows: readonly CsvAddressTxRow[]): string {
  const lines = [CSV_HEADER];
  for (const row of rows) {
    const cells = [
      row.hash,
      row.blockNumber.toString(),
      row.fromAddress,
      row.toAddress,
      row.value,
      csvTimestamp(row.timestamp),
      csvStatus(row.status),
    ].map(cell => escapeCsvField(cell));
    lines.push(cells.join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}
