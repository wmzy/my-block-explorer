// Watchlist panel (Home): ONE source of truth — the backend's watch
// subscriptions (routes/watch.ts + services/WatchService.ts). The former
// browser-local list is gone: it split the mental model (two lists, two
// persistence planes) and mirrored writes silently.
//
// 1. Live matches: derived from the same subscription rows. Matching runs
//    only while THIS page is open against blocks pushed by the live SSE
//    stream — the copy says so. The backend keeps watching (and webhook
//    delivery running) while it runs; browser notifications still need an
//    open tab.
// 2. Subscriptions: add/remove + webhook status, all through the API. A
//    backend-less session renders the honest offline card instead of a
//    dead form.
//
// Cost control (a full-block fetch is the expensive part) for matches:
// - the fetch happens ONLY while the watchlist is non-empty;
// - at most ONE fetch per block event (the stream manager already
//   de-duplicates blocks, and a per-chain scanned marker here makes the
//   guard local and testable);
// - only the first MAX_TXS_SCANNED transactions of a block are examined;
// - a failed fetch skips that block silently (no retry, no error surface).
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
import { useLiveBlockEvents, useWatchEvents, type LiveBlockPayload } from '@/services/liveChain';
import {
  deleteWatchSubscription,
  fetchWatchEvents,
  saveWatchSubscription,
  useWatchSubscriptions,
  watchEventKey,
  WATCH_FEED_ITEMS,
  type WatchEventView,
} from '@/services/watch';

// Hard ceiling on transactions examined per block: enough to cover real
// blocks comfortably, bounded enough that a pathological block cannot
// make matching expensive.
const MAX_TXS_SCANNED = 500;

// Both a browser-notification storm guard and the in-page list length:
// newest matches first, older ones fall off.
const MAX_MATCHES_KEPT = 5;

// Minimal structural view of a viem full-block transaction — matching
// needs exactly from/to/hash.
type ScannedTransaction = { hash: string; from: string; to: string | null };

export type WatchlistMatch = {
  chainId: number;
  address: string;
  blockNumber: string;
  txHash: string;
};

/**
 * Pure matcher: which watched addresses appear as from/to in the given
 * transactions (case-insensitive), at most `cap` results, in scan order.
 */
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

// --- styles ---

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

// --- server-side watching (backend) styles ---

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

// --- component: live matches (derived from the server subscriptions) ---

export default function Watchlist({ chainId, live }: { chainId: number; live: boolean }) {
  const [matches, setMatches] = useState<WatchlistMatch[]>([]);
  // 'unsupported' is our own tier for browsers without the Notification
  // API (matching still runs; only the OS-level alert is missing).
  const [permission, setPermission] = useState<'unsupported' | NotificationPermission>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );

  // Per-chain marker of the last block whose full transaction list was
  // fetched: one fetch per block event even if the stream re-delivers or
  // a re-render re-fires the callback. Stored with its chain so a chain
  // switch cannot collide on block numbers.
  const scannedRef = useRef<{ chainId: number; number: string } | null>(null);

  const permissionRef = useRef(permission);
  permissionRef.current = permission;

  // The subscription list IS the watchlist. `useWatchSubscriptions` is
  // the same query the management card below renders, so both halves can
  // never disagree (the single-source contract).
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

  // Per-live-block matching. Runs only when subscriptions exist (cost
  // control) and only while the stream actually delivers blocks —
  // useLiveBlockEvents never fires in polling mode.
  useLiveBlockEvents(chainId, block => {
    const watchedNow = watchedRef.current;
    if (watchedNow.length === 0) return;
    const scanned = scannedRef.current;
    if (scanned !== null && scanned.chainId === chainId && scanned.number === block.number) return;
    scannedRef.current = { chainId, number: block.number };
    void scanLiveBlock(chainId, block, new Set(watchedNow.map(entry => entry.toLowerCase())));
  });

  // Failure of the per-block scan is a state, not silence (AGENTS.md
  // invariant 9: query failures are not data). The next live block retries;
  // the copy says so instead of implying "no matches in that block".
  const [scanError, setScanError] = useState<string | null>(null);

  // The scan itself. A failed block fetch records the failure (once per
  // failure streak) and skips that block; scannedRef has already moved on.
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
      setScanError(
        'Live matching could not read the newest block — no match claim for it. The next block retries automatically.',
      );
      return;
    }
    setScanError(null);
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
          new Notification('Watchlist activity', {
            body: `${formatAddress(match.address)} in block ${formatNumber(block.number)} · tx ${match.txHash}`,
            tag: `${chainId}-${match.txHash}-${match.address}`,
          });
        } catch {
          // A rejected constructor (e.g. platform restrictions) must not
          // break the in-page record above.
        }
      }
    }
  };

  const permissionCopy: Record<'unsupported' | NotificationPermission, string> = {
    unsupported: 'Browser notifications are not supported here — matches still appear below.',
    default: 'Matches also appear below.',
    granted: 'Notifications on.',
    denied:
      'Blocked by the browser — re-enable site notifications in the browser settings to get alerts. Matches still appear below.',
  };

  return (
    <div data-testid="watchlist" className={panelCard}>
      {watched.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Watchlist — live matches</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={permissionRow}>
              {permission === 'default' && (
                <Button variant="outline" size="sm" onClick={handleEnableNotifications}>
                  Enable notifications
                </Button>
              )}
              <span>{permissionCopy[permission]}</span>
            </div>

            {scanError !== null && (
              <div className={note} role="status">
                {scanError}
              </div>
            )}

            {matches.length > 0 && (
              <div>
                {matches.map(match => (
                  <div
                    key={`${match.chainId}-${match.txHash}-${match.address}`}
                    className={matchRow}
                  >
                    <TypedLink to={`/chain/${match.chainId}/address/${match.address}`}>
                      {formatAddress(match.address)}
                    </TypedLink>{' '}
                    in block {formatNumber(match.blockNumber)} · tx{' '}
                    <TypedLink to={`/chain/${match.chainId}/tx/${match.txHash}`}>
                      {formatHash(match.txHash)}
                    </TypedLink>
                  </div>
                ))}
              </div>
            )}

            <div className={note}>
              Addresses come from the backend subscriptions below — one source of truth for both
              halves. Matching runs only while this page is open, against live blocks pushed by the
              SSE stream, looking at the from/to of each transaction in the newest blocks (first{' '}
              {MAX_TXS_SCANNED} per block). The backend keeps watching while it runs, whether or not
              a tab is open.
              {!live &&
                ' Live stream not connected — matching is inactive while the list updates by polling.'}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Section 2: the backend's own watch service (DB-backed
          subscriptions + live feed) and the only add/remove surface. Owns
          its backend-presence guard so this panel never renders a dead
          form. */}
      <ServerWatchPanel chainId={chainId} />
    </div>
  );
}

// --- component: server-side watching (section 2) ---

// Two-tier copy mirrors the browser panel's add rejections; duplicate and
// full are the SERVER's verdicts here and surface with its messages.
// Same guidance the Contract view's gated writes give (403 = the browser
// has no/wrong token while the server requires ADMIN_TOKEN).
const ADMIN_TOKEN_GUIDANCE =
  'Requires admin token — set it via ⚙ RPC → Admin token. The server must have ADMIN_TOKEN configured.';

const describeServerError = (error: unknown, fallback: string): string => {
  if (error instanceof ApiError) {
    return error.status === 403 ? `${error.message} — ${ADMIN_TOKEN_GUIDANCE}` : error.message;
  }
  return fallback;
};

/**
 * Backend-presence gate: no discovered API base → the honest offline
 * card (never a dead form); a base (initial, late discovery, or manual
 * switch) renders the live panel. Split so the connected half can use
 * hooks unconditionally behind the guard.
 */
function ServerWatchPanel({ chainId }: { chainId: number }) {
  const [apiBase, setApiBaseState] = useState(getApiBase);
  useEffect(() => onApiBaseChange(() => setApiBaseState(getApiBase())), []);

  if (apiBase === '') {
    return (
      <Card className={serverSection}>
        <CardHeader>
          <CardTitle>Watching (local backend)</CardTitle>
        </CardHeader>
        <CardContent>
          <div className={offlineCard}>
            Watching needs the local backend, which is not connected. Start the backend (or fix
            its address in ⚙ RPC settings) to subscribe addresses; the backend keeps watching
            while it runs, and this panel tails its feed.
          </div>
        </CardContent>
      </Card>
    );
  }
  return <ServerWatchPanelConnected key={chainId} chainId={chainId} />;
}

function ServerWatchPanelConnected({ chainId }: { chainId: number }) {
  const subs = useWatchSubscriptions(chainId);
  const [busy, setBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [events, setEvents] = useState<WatchEventView[]>([]);
  // One Control per field: the form clears itself after a successful save
  // (handleAdd), and haze-ui's Input only follows a programmatic reset
  // through a Control — a plain value prop is its initial value.
  const [addressInput, setAddressInput, addressControl] = useControl('');
  const [labelInput, setLabelInput, labelControl] = useControl('');
  const [webhookInput, setWebhookInput, webhookControl] = useControl('');
  const [addError, setAddError] = useState<string | null>(null);

  // Seed the feed with the ring buffer's newest entries; live updates
  // arrive through the SSE watch frames below. A failed seed leaves the
  // feed empty (it fills from the stream) — never fabricated rows.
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

  // Live tail: prepend each pushed event, deduped by its stable key.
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
      setAddError(describeServerError(error, 'Failed to add the subscription.'));
    } finally {
      setBusy(false);
    }
  };

  // Per-row webhook clear: the API's "empty string = clear" channel.
  // The label rides along unchanged so the row keeps its annotation.
  const handleClearWebhook = async (address: string, label: string | null) => {
    setBusy(true);
    setRemoveError(null);
    try {
      await saveWatchSubscription(chainId, address, label, '');
      void subs.refetch();
    } catch (error) {
      setRemoveError(describeServerError(error, 'Failed to clear the webhook.'));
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
      // 404 = someone else removed it first; the refetch shows the truth.
      if (!(error instanceof ApiError && error.status === 404)) {
        setRemoveError(describeServerError(error, 'Failed to remove the subscription.'));
      } else {
        void subs.refetch();
      }
    } finally {
      setBusy(false);
    }
  };

  // Backend dropped after discovery: same honest card as never-connected.
  if (subs.error !== undefined && isBackendUnreachable(subs.error)) {
    return (
      <Card className={serverSection}>
        <CardHeader>
          <CardTitle>Watching (local backend)</CardTitle>
        </CardHeader>
        <CardContent>
          <div className={offlineCard}>
            The backend became unreachable — watching is unavailable until it comes back. Check
            the backend process or its address in ⚙ RPC settings.
          </div>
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
        <CardTitle>Watching (local backend)</CardTitle>
      </CardHeader>
      <CardContent>
        {subs.error !== undefined && (
          <div className={serverErrorRow}>
            Could not load subscriptions — {describeServerError(subs.error, 'request failed')}.
          </div>
        )}
        {removeError !== null && <div className={serverErrorRow}>{removeError}</div>}
        {addError !== null && <div className={serverErrorRow}>{addError}</div>}

        <form
          className={formRow}
          onSubmit={e => {
            e.preventDefault();
            void handleAdd();
          }}
        >
          <Input
            placeholder="0x… address to watch"
            value={addressControl}
            aria-label="Address to watch"
          />
          <Input
            className={labelField}
            placeholder="Label (optional)"
            value={labelControl}
            aria-label="Watch label"
          />
          <Input
            className={webhookField}
            placeholder="Webhook URL (optional, Discord supported)"
            value={webhookControl}
            aria-label="Webhook URL"
          />
          <Button variant="outline" disabled={busy || addressInput.trim() === ''} onClick={() => void handleAdd()}>
            Add
          </Button>
        </form>
        {isDiscordWebhookUrl(webhookInput.trim()) && (
          <div className={discordHint}>Discord webhook detected — sends an embed</div>
        )}

        {subscriptionRows !== undefined && subscriptionRows.length > 0 && (
          <div className={entryList}>
            {subscriptionRows.map(row => (
              <div key={row.address} className={entryRow}>
                <div className={entryMain}>
                  <TypedLink to={`/chain/${chainId}/address/${row.address}`} title={row.address}>
                    {row.label !== null && row.label !== ''
                      ? `${row.label} · ${formatAddress(row.address)}`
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
                      webhook{' '}
                      {row.webhookStatus === null
                        ? 'pending'
                        : row.webhookStatus === 'ok'
                          ? 'ok'
                          : row.webhookStatus}
                      {row.webhookLastAt !== null &&
                        ` · last ${formatRelativeTime(row.webhookLastAt)}`}
                    </span>
                  )}
                </div>
                <span className={rowActions}>
                  <span className={cursorMeta}>
                    {row.lastProcessedBlock !== null
                      ? `through block ${formatNumber(row.lastProcessedBlock)}`
                      : 'starting at the next block'}
                  </span>
                  {row.webhookUrl !== null && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleClearWebhook(row.address, row.label)}
                    >
                      Clear webhook
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleRemove(row.address)}
                  >
                    Remove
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
                  <>
                    <TypedLink to={`/chain/${event.chainId}/address/${event.address}`}>
                      {formatAddress(event.address)}
                    </TypedLink>{' '}
                    in block {formatNumber(event.blockNumber)} · tx{' '}
                    <TypedLink to={`/chain/${event.chainId}/tx/${event.txHash}`}>
                      {formatHash(event.txHash ?? '')}
                    </TypedLink>
                  </>
                )}
              </div>
            ))}
          </div>
        )}

        <div className={note}>
          Watching runs while your local backend runs; browser notifications arrive while an
          explorer tab is open. Gaps wider than 200 blocks are skipped and reported. Watching starts
          at the moment you subscribe — it never walks history. Webhook delivery also runs from the
          backend while it runs: each watched event is POSTed once (5s timeout, one retry), and each
          row shows the recorded outcome of its latest delivery — it does not retry until you re-put
          the subscription.
        </div>
      </CardContent>
    </Card>
  );
}
