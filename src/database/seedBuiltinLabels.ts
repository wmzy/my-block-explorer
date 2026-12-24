import type { db as AppDatabase } from './init';
import { addressLabels } from './schema';
import { BUILTIN_LABELS } from '../config/builtinLabels';
import { createLogger } from '../server/logger';

const logger = createLogger('seed-builtin-labels');

export type LabelSeedDb = Pick<typeof AppDatabase, 'select' | 'insert'>;

export async function seedBuiltinLabels(db: LabelSeedDb): Promise<void> {
  try {
    const existing = await db
      .select({ chainId: addressLabels.chainId })
      .from(addressLabels)
      .limit(1);
    if (existing.length > 0) return;

    // Explicit timestamps: the DuckDB adapter rewrites `default` INSERT tokens to NULL.
    const seededAt = new Date();
    await db
      .insert(addressLabels)
      .values(
        BUILTIN_LABELS.map(entry => ({
          chainId: entry.chainId,
          address: entry.address,
          label: entry.label,
          note: entry.note ?? null,
          source: 'builtin',
          createdAt: seededAt,
          updatedAt: seededAt,
        })),
      )
      .onConflictDoNothing({
        target: [addressLabels.chainId, addressLabels.address],
      });
    logger.info({ count: BUILTIN_LABELS.length }, 'Seeded built-in address labels');
  } catch (error) {
    logger.error({ err: error }, 'Built-in label seeding failed (continuing without seeds)');
  }
}
