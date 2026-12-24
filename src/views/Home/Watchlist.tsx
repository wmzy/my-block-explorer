import { css, cx } from '@linaria/core';
import { useEffect, useRef, useState } from 'react';
import { TypedLink } from '@native-router/react';
import { Input } from 'haze-ui';
import { useControl } from 'react-use-control';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { formatAddress, formatHash, formatNumber, formatRelativeTime } from '@/util/format';
import { isDiscordWebhookUrl } from '@/util/webhooks';
import { createRpcClient } from '@/util/realTimeData';
import { getApiBase, onApiBaseChange } from '@/util/apiBase';
import { isBackendUnreachable } from '@/util/http';
import { ApiError } from '@/util/apiError';
import { ADMIN_TOKEN_REQUIRED_MESSAGE, describeApiError } from '@/util/adminGate';
import { useLiveBlockEvents, useWatchEvents } from '@/services/liveChain';
import type { LiveBlockPayload } from '@/types/blockchain';
import {
  deleteWatchSubscription,
  fetchWatchEvents,
  saveWatchSubscription,
  useWatchSubscriptions,
  watchEventKey,
  WATCH_FEED_ITEMS,
} from '@/services/watch';
import type { WatchFeedEvent } from '@/types/watch';
import { t, useLocale } from '@/i18n';
import { richMessage } from '@/i18n/rich';

const PERMISSION_KEYS = {
  unsupported: 'home.watch.permission.unsupported',
  default: 'home.watch.permission.default',
  granted: 'home.watch.permission.granted',
  denied: 'home.watch.permission.denied',
} as const;

const MAX_TXS_SCANNED = 500;

const MAX_MATCHES_KEPT = 5;

type ScannedTransaction = { hash: string; from: string; to: string | null };

type WatchlistMatch = {
  chainId: number;
  address: string;
  blockNumber: string;
  txHash: string;
};

export function findWatchedMatches(
  transactions: readonly ScannedTransaction[],
  watchedLower: ReadonlySet<string>,
  cap: number,
): { address: string; txHash: string }[] {
  const matches: { address: string; txHash: string }[] = [];
  for (const tx of transactions) {
    const from = tx.from.toLowerCase();
    const to = tx.to?.toLowerCase();
    const hit = watchedLower.has(from)
      ? from
      : to !== undefined && watchedLower.has(to)
        ? to
        : undefined;
    if (hit !== undefined) {
      matches.push({ address: hit, txHash: tx.hash });
      if (matches.length >= cap) break;
    }
  }
  return matches;
}

const panelCard = css`
  margin-bottom: var(--haze-space-6);
`;

const formRow = css`
  display: flex;
  gap: var(--haze-space-2);
  align-items: center;

  input {
    flex: 1;
    min-width: 0;
  }

  @media (max-width: 768px) {
    flex-direction: column;
    align-items: stretch;

    button {
      width: 100%;
    }
  }
`;

const entryRow = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--haze-space-3);
  padding: var(--haze-space-2) 0;
  border-bottom: 1px solid var(--haze-color-border);
  text-align: left;

  &:last-child {
    border-bottom: none;
  }
`;

const entryList = css`
  margin-top: var(--haze-space-3);
`;

const matchRow = css`
  padding: var(--haze-space-2) 0;
  border-bottom: 1px solid var(--haze-color-border);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);

  &:last-child {
    border-bottom: none;
  }
`;

const note = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  margin-top: var(--haze-space-2);
`;

const permissionRow = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  flex-wrap: wrap;
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
`;

const serverSection = css`
  margin-top: var(--haze-space-4);
`;

const offlineCard = css`
  border: 1px dashed var(--haze-color-border);
  border-radius: var(--haze-radius-md, 8px);
  padding: var(--haze-space-4);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-muted);
`;

const serverErrorRow = css`
  margin-top: var(--haze-space-2);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-danger);
`;

const labelField = css`
  flex: 0 0 10rem;

  @media (max-width: 768px) {
    flex: 1 1 auto;
  }
`;

const webhookField = css`
  flex: 1 1 14rem;
  min-width: 0;

  @media (max-width: 768px) {
    flex: 1 1 auto;
  }
`;

const discordHint = css`
  margin-top: var(--haze-space-2);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-primary);
`;

const entryMain = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  min-width: 0;
`;

const webhookMeta = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  overflow-wrap: anywhere;
`;

const webhookStatusFailed = css`
  color: var(--haze-color-danger);
`;

const cursorMeta = css`
  font-size: var(--haze-text-xs);
  color: var(--haze-color-text-muted);
  white-space: nowrap;
`;

const rowActions = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-2);
  flex-shrink: 0;
`;

const gapRow = css`
  padding: var(--haze-space-2) 0;
  border-bottom: 1px solid var(--haze-color-border);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-warning);

  &:last-child {
    border-bottom: none;
  }
`;

function webhookStatusLabel(status: string | null): string {
  if (status === null) return t('home.watch.webhookPending');
  return status === 'ok' ? t('home.watch.webhookOk') : status;
}

export default function Watchlist({ chainId, live }: { chainId: number; live: boolean }) {
  useLocale();
  const [matches, setMatches] = useState<WatchlistMatch[]>([]);
  const [permission, setPermission] = useState<'unsupported' | NotificationPermission>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );

  const scannedRef = useRef<{ chainId: number; number: string } | null>(null);

  const permissionRef = useRef(permission);
  permissionRef.current = permission;

  const subs = useWatchSubscriptions(chainId);
  const watched = (subs.data ?? [])
    .filter(row => row.chainId === chainId)
    .map(row => row.address);
  const watchedRef = useRef<string[]>([]);
  watchedRef.current = watched;

  const handleEnableNotifications = () => {
    if (typeof Notification === 'undefined') return;
    void Notification.requestPermission().then(setPermission);
  };

  useLiveBlockEvents(chainId, block => {
    const watchedNow = watchedRef.current;
    if (watchedNow.length === 0) return;
    const scanned = scannedRef.current;
    if (scanned !== null && scanned.chainId === chainId && scanned.number === block.number) return;
    scannedRef.current = { chainId, number: block.number };
    void scanLiveBlock(chainId, block, new Set(watchedNow.map(entry => entry.toLowerCase())));
  });

  const [scanFailed, setScanFailed] = useState(false);

  const scanLiveBlock = async (
    chainId: number,
    block: LiveBlockPayload,
    watchedLower: ReadonlySet<string>,
  ) => {
    let transactions: readonly ScannedTransaction[];
    try {
      const client = await createRpcClient(chainId);
      const full = await client.getBlock({
        blockNumber: BigInt(block.number),
        includeTransactions: true,
      });
      transactions = full.transactions;
    } catch {
      setScanFailed(true);
      return;
    }
    setScanFailed(false);
    const found = findWatchedMatches(
      transactions.slice(0, MAX_TXS_SCANNED),
      watchedLower,
      MAX_MATCHES_KEPT,
    );
    if (found.length === 0) return;

    setMatches(prev =>
      [
        ...found.map(match => ({
          chainId,
          address: match.address,
          blockNumber: block.number,
          txHash: match.txHash,
        })),
        ...prev,
      ].slice(0, MAX_MATCHES_KEPT),
    );

    if (permissionRef.current === 'granted') {
      for (const match of found) {
        try {
          new Notification(t('home.watch.notificationTitle'), {
            body: t('home.watch.match', {
              address: formatAddress(match.address),
              block: formatNumber(block.number),
              tx: match.txHash,
            }),
            tag: `${chainId}-${match.txHash}-${match.address}`,
          });
        } catch {
          // A rejected constructor (e.g. platform restrictions) must not
          // break the in-page record above.
        }
      }
    }
  };

  return (
    <div data-testid="watchlist" className={panelCard}>
      {watched.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('home.watch.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={permissionRow}>
              {permission === 'default' && (
                <Button variant="outline" size="sm" onClick={handleEnableNotifications}>
                  {t('home.watch.enableNotifications')}
                </Button>
              )}
              <span>{t(PERMISSION_KEYS[permission])}</span>
            </div>

            {scanFailed && (
              <div className={note} role="status">
                {t('home.watch.scanFailed')}
              </div>
            )}

            {matches.length > 0 && (
              <div>
                {matches.map(match => (
                  <div
                    key={`${match.chainId}-${match.txHash}-${match.address}`}
                    className={matchRow}
                  >
                    {richMessage('home.watch.match', {
                      address: (
                        <TypedLink to={`/chain/${match.chainId}/address/${match.address}`}>
                          {formatAddress(match.address)}
                        </TypedLink>
                      ),
                      block: formatNumber(match.blockNumber),
                      tx: (
                        <TypedLink to={`/chain/${match.chainId}/tx/${match.txHash}`}>
                          {formatHash(match.txHash)}
                        </TypedLink>
                      ),
                    })}
                  </div>
                ))}
              </div>
            )}

            <div className={note}>
              {!live
                ? t('home.watch.noteJoin', {
                    first: t('home.watch.sourceNote', { limit: MAX_TXS_SCANNED }),
                    second: t('home.watch.streamDown'),
                  })
                : t('home.watch.sourceNote', { limit: MAX_TXS_SCANNED })}
            </div>
          </CardContent>
        </Card>
      )}

      <ServerWatchPanel chainId={chainId} />
    </div>
  );
}

function ServerWatchPanel({ chainId }: { chainId: number }) {
  useLocale();
  const [apiBase, setApiBaseState] = useState(getApiBase);
  useEffect(() => onApiBaseChange(() => setApiBaseState(getApiBase())), []);

  if (apiBase === '') {
    return (
      <Card className={serverSection}>
        <CardHeader>
          <CardTitle>{t('home.watch.serverTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className={offlineCard}>{t('home.watch.offline')}</div>
        </CardContent>
      </Card>
    );
  }
  return <ServerWatchPanelConnected key={chainId} chainId={chainId} />;
}

function ServerWatchPanelConnected({ chainId }: { chainId: number }) {
  useLocale();
  const subs = useWatchSubscriptions(chainId);
  const [busy, setBusy] = useState(false);
  const [removeError, setRemoveError] = useState<{
    action: 'clearWebhook' | 'remove';
    error: unknown;
  } | null>(null);
  const [events, setEvents] = useState<WatchFeedEvent[]>([]);
  const [addressInput, setAddressInput, addressControl] = useControl('');
  const [labelInput, setLabelInput, labelControl] = useControl('');
  const [webhookInput, setWebhookInput, webhookControl] = useControl('');
  const [addError, setAddError] = useState<{ error: unknown } | null>(null);

  useEffect(() => {
    let alive = true;
    fetchWatchEvents(chainId, WATCH_FEED_ITEMS)
      .then(seed => {
        if (alive) setEvents(seed);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [chainId]);

  useWatchEvents(chainId, event => {
    setEvents(prev =>
      [event, ...prev.filter(existing => watchEventKey(existing) !== watchEventKey(event))].slice(
        0,
        WATCH_FEED_ITEMS,
      ),
    );
  });

  const handleAdd = async () => {
    const address = addressInput.trim();
    if (address === '') return;
    setBusy(true);
    setAddError(null);
    try {
      const label = labelInput.trim();
      const webhook = webhookInput.trim();
      await saveWatchSubscription(
        chainId,
        address,
        label === '' ? null : label,
        webhook === '' ? undefined : webhook,
      );
      setAddressInput('');
      setLabelInput('');
      setWebhookInput('');
      void subs.refetch();
    } catch (error) {
      setAddError({ error });
    } finally {
      setBusy(false);
    }
  };

  const handleClearWebhook = async (address: string, label: string | null) => {
    setBusy(true);
    setRemoveError(null);
    try {
      await saveWatchSubscription(chainId, address, label, '');
      void subs.refetch();
    } catch (error) {
      setRemoveError({ action: 'clearWebhook', error });
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (address: string) => {
    setBusy(true);
    setRemoveError(null);
    try {
      await deleteWatchSubscription(chainId, address);
      void subs.refetch();
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) {
        setRemoveError({ action: 'remove', error });
      } else {
        void subs.refetch();
      }
    } finally {
      setBusy(false);
    }
  };

  if (subs.error !== undefined && isBackendUnreachable(subs.error)) {
    return (
      <Card className={serverSection}>
        <CardHeader>
          <CardTitle>{t('home.watch.serverTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className={offlineCard}>{t('home.watch.unreachable')}</div>
        </CardContent>
      </Card>
    );
  }

  const subscriptions = subs.data;
  const subscriptionRows = subscriptions?.every(row => row.chainId === chainId)
    ? subscriptions
    : undefined;

  return (
    <Card className={serverSection}>
      <CardHeader>
        <CardTitle>{t('home.watch.serverTitle')}</CardTitle>
      </CardHeader>
      <CardContent>
        {subs.error !== undefined && (
          <div className={serverErrorRow}>
            {t('home.watch.loadFailed', {
              reason: describeApiError(
                subs.error,
                t('home.watch.requestFailed'),
                ADMIN_TOKEN_REQUIRED_MESSAGE,
              ),
            })}
          </div>
        )}
        {removeError !== null && (
          <div className={serverErrorRow}>
            {describeApiError(
              removeError.error,
              removeError.action === 'clearWebhook'
                ? t('home.watch.clearWebhookFailed')
                : t('home.watch.removeFailed'),
            )}
          </div>
        )}
        {addError !== null && (
          <div className={serverErrorRow}>
            {describeApiError(addError.error, t('home.watch.addFailed'))}
          </div>
        )}

        <form
          className={formRow}
          onSubmit={e => {
            e.preventDefault();
            void handleAdd();
          }}
        >
          <Input
            placeholder={t('home.watch.addressPlaceholder')}
            value={addressControl}
            aria-label={t('home.watch.addressLabel')}
          />
          <Input
            className={labelField}
            placeholder={t('home.watch.labelPlaceholder')}
            value={labelControl}
            aria-label={t('home.watch.labelAria')}
          />
          <Input
            className={webhookField}
            placeholder={t('home.watch.webhookPlaceholder')}
            value={webhookControl}
            aria-label={t('home.watch.webhookAria')}
          />
          <Button variant="outline" disabled={busy || addressInput.trim() === ''} onClick={() => void handleAdd()}>
            {t('home.watch.add')}
          </Button>
        </form>
        {isDiscordWebhookUrl(webhookInput.trim()) && (
          <div className={discordHint}>{t('home.watch.discordHint')}</div>
        )}

        {subscriptionRows !== undefined && subscriptionRows.length > 0 && (
          <div className={entryList}>
            {subscriptionRows.map(row => (
              <div key={row.address} className={entryRow}>
                <div className={entryMain}>
                  <TypedLink to={`/chain/${chainId}/address/${row.address}`} title={row.address}>
                    {row.label !== null && row.label !== ''
                      ? t('home.watch.labeledAddress', {
                          label: row.label,
                          address: formatAddress(row.address),
                        })
                      : formatAddress(row.address)}
                  </TypedLink>
                  {row.webhookUrl !== null && (
                    <span
                      className={cx(
                        webhookMeta,
                        row.webhookStatus !== null &&
                        row.webhookStatus !== 'ok' &&
                        webhookStatusFailed,
                      )}
                      title={row.webhookUrl}
                    >
                      {row.webhookLastAt !== null
                        ? t('home.watch.webhookStatusLast', {
                            status: webhookStatusLabel(row.webhookStatus),
                            time: formatRelativeTime(row.webhookLastAt),
                          })
                        : t('home.watch.webhookStatus', {
                            status: webhookStatusLabel(row.webhookStatus),
                          })}
                    </span>
                  )}
                </div>
                <span className={rowActions}>
                  <span className={cursorMeta}>
                    {row.lastProcessedBlock !== null
                      ? t('home.watch.throughBlock', {
                          block: formatNumber(row.lastProcessedBlock),
                        })
                      : t('home.watch.startNext')}
                  </span>
                  {row.webhookUrl !== null && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleClearWebhook(row.address, row.label)}
                    >
                      {t('home.watch.clearWebhook')}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleRemove(row.address)}
                  >
                    {t('home.watch.remove')}
                  </Button>
                </span>
              </div>
            ))}
          </div>
        )}

        {events.length > 0 && (
          <div className={entryList}>
            {events.map(event => (
              <div key={watchEventKey(event)} className={event.kind === 'gap' ? gapRow : matchRow}>
                {event.kind === 'gap' ? (
                  event.message
                ) : (
                  richMessage('home.watch.match', {
                    address: (
                      <TypedLink to={`/chain/${event.chainId}/address/${event.address}`}>
                        {formatAddress(event.address)}
                      </TypedLink>
                    ),
                    block: formatNumber(event.blockNumber),
                    tx: (
                      <TypedLink to={`/chain/${event.chainId}/tx/${event.txHash}`}>
                        {formatHash(event.txHash ?? '')}
                      </TypedLink>
                    ),
                  })
                )}
              </div>
            ))}
          </div>
        )}

        <div className={note}>{t('home.watch.backendNote')}</div>
      </CardContent>
    </Card>
  );
}
