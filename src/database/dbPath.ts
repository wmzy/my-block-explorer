export function parseMainDbPath(databaseUrl: string | undefined): string {
  if (databaseUrl?.startsWith('duckdb://')) {
    return databaseUrl.slice('duckdb://'.length);
  }
  return 'data/blockchain.db';
}
