import { and, count, desc, eq } from 'drizzle-orm';
import { db, sqlCountTotal } from '../../database/init';
import {
  addressScanJobs,
  addressScanFindings,
  addressScanInternalTxs,
  type AddressScanJobRecord,
  type AddressScanFindingRecord,
} from '../../database/schema';
import type { DiscoveredTransaction } from '../AddressService';
import { errorMessage } from '../../util/errorHandler';
import { INTERRUPTED_BY_RESTART_MESSAGE } from '../../util/interruptedRow';
import { createLogger } from '../../server/logger';
import type { ScanJobStatus } from './scanModel';

const logger = createLogger('address-scan-service');

export const getScanJobRow = async (
  chainId: number,
  address: string,
): Promise<AddressScanJobRecord | null> => {
  const rows = await db
    .select()
    .from(addressScanJobs)
    .where(
      and(eq(addressScanJobs.chainId, chainId), eq(addressScanJobs.address, address.toLowerCase())),
    )
    .limit(1);
  return rows[0] ?? null;
};

export const getScanFindings = async (
  chainId: number,
  address: string,
  { limit = 500 }: { limit?: number } = {},
): Promise<AddressScanFindingRecord[]> =>
  db
    .select()
    .from(addressScanFindings)
    .where(
      and(
        eq(addressScanFindings.chainId, chainId),
        eq(addressScanFindings.address, address.toLowerCase()),
      ),
    )
    .orderBy(desc(addressScanFindings.blockNumber), desc(addressScanFindings.txHash))
    .limit(limit);

export type ScanJobUpdate = Partial<{
  cursorBlock: bigint;
  txsFound: number;
  status: ScanJobStatus;
  errorMessage: string | null;
  tracesSupported: boolean | null;
  tracesRecorded: number;
}>;

export const updateScanJobRow = async (
  chainId: number,
  address: string,
  updates: ScanJobUpdate,
  options?: { onlyIfRunning?: boolean },
): Promise<void> => {
  const conditions = [
    eq(addressScanJobs.chainId, chainId),
    eq(addressScanJobs.address, address.toLowerCase()),
  ];
  if (options?.onlyIfRunning) conditions.push(eq(addressScanJobs.status, 'running'));
  await db
    .update(addressScanJobs)
    .set({ ...updates, updatedAt: new Date() })
    .where(and(...conditions));
};

export const failScanJob = async (chainId: number, address: string, err: unknown): Promise<void> => {
  const message = errorMessage(err);
  logger.error({ err, chainId, address, message }, 'Address scan job errored');
  await updateScanJobRow(
    chainId,
    address,
    { status: 'error', errorMessage: message },
    { onlyIfRunning: true },
  );
};

export const countFindings = async (chainId: number, address: string): Promise<number> => {
  const rows = await db
    .select({ value: count() })
    .from(addressScanFindings)
    .where(
      and(
        eq(addressScanFindings.chainId, chainId),
        eq(addressScanFindings.address, address.toLowerCase()),
      ),
    );
  return sqlCountTotal(rows);
};

export const countInternalTxs = async (chainId: number, address: string): Promise<number> => {
  const rows = await db
    .select({ value: count() })
    .from(addressScanInternalTxs)
    .where(
      and(
        eq(addressScanInternalTxs.chainId, chainId),
        eq(addressScanInternalTxs.address, address.toLowerCase()),
      ),
    );
  return sqlCountTotal(rows);
};

type ScanWriteHandle = Pick<typeof db, 'delete' | 'insert'>;

export const deleteFindings = async (
  chainId: number,
  address: string,
  executor: ScanWriteHandle = db,
): Promise<void> => {
  await executor
    .delete(addressScanFindings)
    .where(
      and(
        eq(addressScanFindings.chainId, chainId),
        eq(addressScanFindings.address, address.toLowerCase()),
      ),
    );
};

export const deleteInternalTxs = async (
  chainId: number,
  address: string,
  executor: ScanWriteHandle = db,
): Promise<void> => {
  await executor
    .delete(addressScanInternalTxs)
    .where(
      and(
        eq(addressScanInternalTxs.chainId, chainId),
        eq(addressScanInternalTxs.address, address.toLowerCase()),
      ),
    );
};

export const persistFindings = async (
  chainId: number,
  address: string,
  txs: readonly DiscoveredTransaction[],
): Promise<void> => {
  if (txs.length === 0) return;
  const rows = txs.map(tx => ({
    chainId,
    address: address.toLowerCase(),
    txHash: tx.hash.toLowerCase() as `0x${string}`,
    blockNumber: tx.blockNumber,
  }));
  await db
    .insert(addressScanFindings)
    .values(rows)
    .onConflictDoNothing({
      target: [
        addressScanFindings.chainId,
        addressScanFindings.address,
        addressScanFindings.txHash,
      ],
    });
};

export const persistScanJobRow = async (
  values: typeof addressScanJobs.$inferInsert,
  executor: ScanWriteHandle = db,
): Promise<void> => {
  await executor
    .insert(addressScanJobs)
    .values(values)
    .onConflictDoUpdate({
      target: [addressScanJobs.chainId, addressScanJobs.address],
      set: {
        fromBlock: values.fromBlock,
        toBlock: values.toBlock,
        cursorBlock: values.cursorBlock,
        status: values.status,
        txsFound: values.txsFound,
        tracesRequested: values.tracesRequested,
        tracesSupported: values.tracesSupported,
        tracesRecorded: values.tracesRecorded,
        errorMessage: values.errorMessage,
        updatedAt: values.updatedAt,
      },
    });
};

export const reconcileInterruptedAddressScans = async (): Promise<void> => {
  await db
    .update(addressScanJobs)
    .set({
      status: 'error',
      errorMessage: INTERRUPTED_BY_RESTART_MESSAGE,
      updatedAt: new Date(),
    })
    .where(eq(addressScanJobs.status, 'running'));
};
