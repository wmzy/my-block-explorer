import { Hono } from 'hono';
import { createLogger } from '../server/logger';
import { requireAdminToken, requireAdminTokenIfConfigured } from '../middleware/admin-token';
import { createRateLimiter, getRateLimitStats } from '../middleware/rate-limit';
import { createApiError, readJsonBody } from '../util/api-error';
import {
  collectTargetStats,
  resolveServerUninstallTargets,
  type TargetStats,
} from '../uninstall';
import {
  SELF_DESTRUCT_GRACE_MS,
  UNINSTALL_CONFIRM_PHRASE,
  scheduleSelfDestruct,
} from '../services/selfDestruct';
import {
  collectDeepScanSummary,
  collectIndexingSummary,
  collectMetaSummary,
  collectStorageSummary,
  collectWatchSummary,
} from '../services/OpsService';
import { artifactVerifyService } from '../services/ArtifactVerifyService';

const logger = createLogger('ops-routes');

const app = new Hono();

app.use('/ops/uninstall/*', requireAdminToken);

app.use('/ops/*', requireAdminTokenIfConfigured);

const opsSummaryLimiter = createRateLimiter({
  name: 'ops-summary',
  requestsPerMinute: 6,
  burst: 3,
});

type SectionKey = 'storage' | 'indexing' | 'watch' | 'deepScan';

function sectionValue<T>(
  outcome: PromiseSettledResult<T>,
  section: SectionKey,
): T | { error: 'unavailable' } {
  if (outcome.status === 'fulfilled') return outcome.value;
  logger.warn({ err: outcome.reason, section }, 'Ops summary section unavailable');
  return { error: 'unavailable' };
}

app.get('/ops/summary', opsSummaryLimiter, async c => {
  const settled = await Promise.allSettled([
    collectStorageSummary(),
    collectIndexingSummary(),
    collectWatchSummary(),
    collectDeepScanSummary(),
  ]);

  c.header('Cache-Control', 'no-store');
  return c.json({
    meta: collectMetaSummary(),
    storage: sectionValue(settled[0], 'storage'),
    indexing: sectionValue(settled[1], 'indexing'),
    watch: sectionValue(settled[2], 'watch'),
    rateLimit: { buckets: getRateLimitStats() },
    deepScan: sectionValue(settled[3], 'deepScan'),
    artifacts: artifactVerifyService.getSummary(),
  });
});

const opsArtifactsRescanLimiter = createRateLimiter({
  name: 'ops-artifacts-rescan',
  requestsPerMinute: 4,
  burst: 2,
});

app.post('/ops/artifacts/rescan', opsArtifactsRescanLimiter, async c => {
  const summary = await artifactVerifyService.scan();
  c.header('Cache-Control', 'no-store');
  return c.json(summary);
});

const opsUninstallLimiter = createRateLimiter({
  name: 'ops-uninstall',
  requestsPerMinute: 4,
  burst: 3,
});

const previewEntry = (entry: TargetStats) => ({
  kind: entry.target.kind,
  path: entry.target.path,
  label: entry.target.label,
  exists: entry.exists,
  bytes: entry.bytes,
  files: entry.files,
});

app.post('/ops/uninstall/preview', opsUninstallLimiter, async c => {
  const targets = resolveServerUninstallTargets();
  const stats = await collectTargetStats(targets);
  const existing = stats.filter(entry => entry.exists);
  c.header('Cache-Control', 'no-store');
  return c.json({
    targets: stats.map(previewEntry),
    existingBytes: existing.reduce((sum, entry) => sum + entry.bytes, 0),
    existingFiles: existing.reduce((sum, entry) => sum + entry.files, 0),
    confirmPhrase: UNINSTALL_CONFIRM_PHRASE,
  });
});

app.post('/ops/uninstall', opsUninstallLimiter, async c => {
  const body = await readJsonBody(
    c,
    'invalid_json',
    'Request body must be JSON: {"confirm": "uninstall"}.',
  );
  const confirm =
    typeof body === 'object' && body !== null
      ? (body as Record<string, unknown>).confirm
      : undefined;
  if (confirm !== UNINSTALL_CONFIRM_PHRASE) {
    return c.json(
      createApiError(
        400,
        'confirmation_mismatch',
        `Confirmation mismatch — the body must carry {"confirm": "${UNINSTALL_CONFIRM_PHRASE}"} verbatim.`,
      ),
      400,
    );
  }
  if (!scheduleSelfDestruct()) {
    return c.json(
      createApiError(
        409,
        'already_scheduled',
        'Self-destruct already armed — this backend is shutting down.',
      ),
      409,
    );
  }
  logger.warn('Self-destruct armed via /api/ops/uninstall — shutting down and erasing data.');
  c.header('Cache-Control', 'no-store');
  return c.json({ status: 'scheduled', graceMs: SELF_DESTRUCT_GRACE_MS }, 202);
});

export default app;
