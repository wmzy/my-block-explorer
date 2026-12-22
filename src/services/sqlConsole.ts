import { get, post, withSignal, api, longRunningApi } from '@/util/http';
import { bindQueryFn, createQueryCache, createQueryHook } from '@/util/useQuery';

export type SqlCellValue =
  null | boolean | number | string | SqlCellValue[] | { [key: string]: SqlCellValue };

export type SqlQueryResult = {
  columns: string[];
  rows: SqlCellValue[][];
  rowCount: number;
  truncated: boolean;
};

type SqlTableSchema = { table: string; columns: string[] };

async function fetchSqlTables(signal?: AbortSignal): Promise<SqlTableSchema[] | undefined> {
  const body = await get<{ tables: SqlTableSchema[] }>(
    '/api/sql/tables',
    undefined,
    withSignal(api, signal),
  );
  return body.tables;
}

export async function runSqlQuery(sql: string, signal?: AbortSignal): Promise<SqlQueryResult> {
  return post<SqlQueryResult>('/api/sql/query', { sql }, withSignal(longRunningApi, signal));
}

const sqlTablesCache = createQueryCache<SqlTableSchema[] | undefined, []>('sql-tables');

const querySqlTables = bindQueryFn(fetchSqlTables, sqlTablesCache);

const useSqlTablesQuery = createQueryHook({ queryFn: querySqlTables });

export function useSqlTables() {
  return useSqlTablesQuery([]);
}
