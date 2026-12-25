import { useCallback, useEffect, useRef, useState } from 'react';
import { cx } from '@linaria/core';
import { Button } from '@/components/ui/Button';
import {
  clearDevNodeProbeCache,
  fetchDevAccounts,
  fetchDevHead,
  fetchPendingPool,
  getAutomine,
  getIntervalMining,
  probeDevNode,
  readSnapshots,
  type DevAccount,
  type DevNodeKind,
  type DevNodeProbe,
  type DevPoolResult,
  type DevSnapshot,
} from '@/services/devNode';
import { errorMessage } from '@/util/errorHandler';
import { noticeBoxError } from '@/views/Contract/styles';
import { AccountsCard } from './AccountsCard';
import { ConfirmDialog, type ConfirmRequest } from './ConfirmDialog';
import { NodeCard } from './NodeCard';
import { DevCard } from './parts';
import { PoolCard } from './PoolCard';
import { ResetCard } from './ResetCard';
import { SnapshotsCard } from './SnapshotsCard';
import { consoleGrid, feedback, loadError, muted } from './styles';
import { t, useLocale } from '@/i18n';
import { richMessage } from '@/i18n/rich';

type SnapshotList = { snapshots: DevSnapshot[]; error: string | null };

// Snapshots live in this browser's storage; a storage failure is reported, never shown as "none".
const readSnapshotList = (chainId: number): SnapshotList => {
  try {
    return { snapshots: readSnapshots(chainId), error: null };
  } catch (error) {
    return { snapshots: [], error: errorMessage(error, t('common.unknownError')) };
  }
};

// Probe once per chain (and once per Retry): the probe itself is the cache-busting step, so a
// retry clears the shared cache before asking again.
export function DevConsole({ chainId }: { chainId: number }) {
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    clearDevNodeProbeCache();
    setAttempt(current => current + 1);
  };
  return <ProbeSession key={attempt} chainId={chainId} onRetry={retry} />;
}

function ProbeSession({ chainId, onRetry }: { chainId: number; onRetry: () => void }) {
  useLocale();
  const [probe, setProbe] = useState<DevNodeProbe | null>(null);

  useEffect(() => {
    let cancelled = false;
    void probeDevNode(chainId)
      .catch((error: unknown): DevNodeProbe => ({
        status: 'error',
        message: errorMessage(error, t('common.unknownError')),
        chainId,
      }))
      .then(result => {
        if (!cancelled) setProbe(result);
      });
    return () => {
      cancelled = true;
    };
  }, [chainId]);

  if (probe === null) {
    return (
      <p className={muted} data-testid="dev-probe-checking">
        {t('dev.probe.checking')}
      </p>
    );
  }

  if (probe.status === 'error') {
    return (
      <DevCard
        testId="dev-probe-error"
        title={t('dev.probe.failedTitle')}
        description={t('dev.probe.failedDescription')}
      >
        <p role="alert" data-testid="dev-probe-message">
          {probe.message}
        </p>
        <Button data-testid="dev-probe-retry" variant="secondary" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      </DevCard>
    );
  }

  if (probe.status === 'not-dev') {
    return (
      <DevCard
        testId="dev-not-dev-node"
        title={t('dev.notDev.title')}
        description={t('dev.notDev.description')}
      >
        <p>
          {t('dev.notDev.clientVersion')}{' '}
          <code className={muted} data-testid="dev-client-version">
            {probe.clientVersion ?? t('dev.notDev.notReported')}
          </code>
        </p>
        <p>
          {richMessage('dev.notDev.howTo', {
            url: <code className={muted}>http://127.0.0.1:8545</code>,
          })}
        </p>
        <Button data-testid="dev-probe-retry" variant="secondary" onClick={onRetry}>
          {t('dev.notDev.checkAgain')}
        </Button>
      </DevCard>
    );
  }

  return <DevWorkspace chainId={chainId} kind={probe.kind} clientVersion={probe.clientVersion} />;
}

function DevWorkspace({
  chainId,
  kind,
  clientVersion,
}: {
  chainId: number;
  kind: DevNodeKind;
  clientVersion: string;
}) {
  useLocale();
  const [head, setHead] = useState<number | null>(null);
  const [accounts, setAccounts] = useState<DevAccount[] | null>(null);
  const [automine, setAutomine] = useState<boolean | null>(null);
  const [intervalMs, setIntervalMs] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [pool, setPool] = useState<DevPoolResult | null>(null);
  const [poolLoaded, setPoolLoaded] = useState(false);
  const [poolError, setPoolError] = useState<string | null>(null);
  const [snapshotList, setSnapshotList] = useState<SnapshotList>(() => readSnapshotList(chainId));
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refreshInFlight = useRef(false);
  const rerunRefresh = useRef(false);
  const poolLoadedRef = useRef(false);

  const refresh = useCallback(async () => {
    if (refreshInFlight.current) {
      rerunRefresh.current = true;
      return;
    }
    refreshInFlight.current = true;
    setRefreshing(true);
    const failures: string[] = [];
    const attempt = async (section: string, task: () => Promise<void>) => {
      try {
        await task();
      } catch (error) {
        failures.push(
          t('dev.load.failure', {
            section,
            error: errorMessage(error, t('common.unknownError')),
          }),
        );
      }
    };
    try {
      await Promise.all([
        attempt(t('dev.section.head'), async () => {
          const value = await fetchDevHead(chainId);
          if (mounted.current) setHead(value);
        }),
        attempt(t('dev.section.accounts'), async () => {
          const value = await fetchDevAccounts(chainId);
          if (mounted.current) setAccounts(value);
        }),
        attempt(t('dev.section.automine'), async () => {
          const value = await getAutomine(chainId, kind);
          if (mounted.current) setAutomine(value);
        }),
        attempt(t('dev.section.intervalMining'), async () => {
          const value = await getIntervalMining(chainId, kind);
          if (mounted.current) setIntervalMs(value);
        }),
      ]);
    } finally {
      refreshInFlight.current = false;
      if (mounted.current) {
        setRefreshing(false);
        setRefreshError(failures.length === 0 ? null : failures.join(' · '));
      }
      if (rerunRefresh.current) {
        rerunRefresh.current = false;
        void refresh();
      }
    }
  }, [chainId, kind]);

  const loadPool = useCallback(async () => {
    try {
      const result = await fetchPendingPool(chainId);
      if (!mounted.current) return;
      setPool(result);
      setPoolError(null);
    } catch (error) {
      if (!mounted.current) return;
      setPool(null);
      setPoolError(errorMessage(error, t('common.unknownError')));
    } finally {
      poolLoadedRef.current = true;
      if (mounted.current) setPoolLoaded(true);
    }
  }, [chainId]);

  useEffect(() => {
    void (async () => {
      await refresh();
      await loadPool();
    })();
  }, [refresh, loadPool]);

  const reloadSnapshots = useCallback(() => {
    if (mounted.current) setSnapshotList(readSnapshotList(chainId));
  }, [chainId]);

  const refreshFromButton = useCallback(() => {
    void (async () => {
      await refresh();
      if (poolLoadedRef.current) await loadPool();
    })();
  }, [refresh, loadPool]);

  const refreshEverything = useCallback(async () => {
    await refresh();
    await loadPool();
    reloadSnapshots();
  }, [refresh, loadPool, reloadSnapshots]);

  const askConfirm = useCallback((request: ConfirmRequest) => setConfirm(request), []);

  return (
    <>
      {refreshError !== null && (
        <div
          role="alert"
          data-testid="dev-load-error"
          className={cx(noticeBoxError, feedback, loadError)}
        >
          <span>{t('dev.load.banner', { errors: refreshError })}</span>
          <Button
            data-testid="dev-load-retry"
            variant="secondary"
            size="sm"
            disabled={refreshing}
            onClick={() => void refresh()}
          >
            {t('common.retry')}
          </Button>
        </div>
      )}

      <div className={consoleGrid}>
        <NodeCard
          chainId={chainId}
          kind={kind}
          clientVersion={clientVersion}
          head={head}
          automine={automine}
          intervalMs={intervalMs}
          onChanged={refresh}
        />
        <AccountsCard
          chainId={chainId}
          kind={kind}
          accounts={accounts}
          refreshing={refreshing}
          onRefresh={refreshFromButton}
          onAccountsChanged={refresh}
        />
        <SnapshotsCard
          chainId={chainId}
          snapshots={snapshotList.snapshots}
          readError={snapshotList.error}
          onListChanged={reloadSnapshots}
          onReverted={() => void refresh()}
          askConfirm={askConfirm}
        />
        <PoolCard
          chainId={chainId}
          kind={kind}
          pool={pool}
          poolLoaded={poolLoaded}
          poolError={poolError}
          onLoad={loadPool}
          askConfirm={askConfirm}
        />
        <ResetCard
          chainId={chainId}
          kind={kind}
          askConfirm={askConfirm}
          onResetDone={refreshEverything}
        />
      </div>

      {confirm !== null && <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />}
    </>
  );
}
