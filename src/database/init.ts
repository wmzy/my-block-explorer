export { db } from './drizzle';

export * from './schema';

export function sqlCountTotal(rows: ReadonlyArray<{ value: number }>): number {
  return rows[0]?.value || 0;
}
