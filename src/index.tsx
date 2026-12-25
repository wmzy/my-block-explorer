import { createRoot } from 'react-dom/client';
import { cx } from '@linaria/core';
import { lightTheme, motion, spacing, typography } from 'haze-ui';
import 'haze-ui/css/tokens.css';
import '@/theme.css';
import { LocaleProvider, ToastContainer, toast } from 'haze-ui';
import App from '@/views';
import { initLocale, preloadLocale, resetLocaleToEnglish, t, useLocale } from '@/i18n';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { DiscoveryGate } from '@/components/ServiceSetup';
import { ServiceDiscoveryProvider } from '@/hooks/ServiceDiscoveryContext';
import { useServiceDiscovery } from '@/hooks/ServiceDiscoveryContext';
import { readThemePreference, setDocumentThemeAttribute } from '@/themePreference';
import { getApiBase, onApiBaseChange } from '@/util/apiBase';
import { formatAddress, formatNumber } from '@/util/format';
import { getPreferredChainId, readRememberedChainId } from '@/views/Home/Landing';
import { subscribeWatchEvents } from '@/services/liveChain';
import type { WatchFeedEvent } from '@/types/watch';
import { watchEventKey } from '@/services/watch';
import { registerPwa } from '@/util/pwa';
import { ensureBuiltInChainsLoaded } from '@/config/chains';

(function restoreSpaRoute() {
  const hash = window.location.hash;
  if (hash?.startsWith('#/')) {
    const route = hash.slice(2);
    const base = import.meta.env.BASE_URL?.replace(/\/+$/, '') ?? '';
    const targetPath = `${base}/${route}`;
    if (window.location.pathname !== targetPath) {
      window.history.replaceState(null, '', targetPath);
    }
    window.location.hash = '';
  }
})();

setDocumentThemeAttribute(readThemePreference());
// Resolve the interface language before the first render (sets <html lang>), like the theme.
const initialLocale = initLocale();

void ensureBuiltInChainsLoaded();

function Root() {
  // Subscribing here (not in a child) makes a language switch re-create the element tree,
  // so every `t()`-using descendant re-renders without remounting state.
  const locale = useLocale();
  const { status, error, isScanning, setApiUrl, discover, switchedFromManual } =
    useServiceDiscovery();

  return (
    // haze-ui's LocaleProvider picks its bundled zh-CN copy for zh* locales (dialogs, toasts,
    // selects, pagination). All four haze-ui scopes are token carriers; without `motion`,
    // every var(--haze-duration-*) is invalid.
    <LocaleProvider locale={locale}>
      <div className={cx(lightTheme, spacing, typography, motion)}>
        <ToastContainer>
          <DiscoveryGate
            status={status}
            error={error}
            isScanning={isScanning}
            setApiUrl={setApiUrl}
            discover={discover}
            switchedFromManual={switchedFromManual}
          >
            <ErrorBoundary>
              <App />
            </ErrorBoundary>
          </DiscoveryGate>
        </ToastContainer>
      </div>
    </LocaleProvider>
  );
}

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root container not found');
}

const root = createRoot(container);

void (async () => {
  let localeLoadFailed = false;
  try {
    await preloadLocale(initialLocale);
  } catch {
    // zh-CN is a lazy chunk; if it cannot be downloaded the app stays in English.
    resetLocaleToEnglish();
    localeLoadFailed = true;
  }
  root.render(
    <ServiceDiscoveryProvider>
      <Root />
    </ServiceDiscoveryProvider>,
  );
  if (localeLoadFailed) toast.danger(t('settings.language.loadFailed'));
})();

(function wireWatchNotifications() {
  if (typeof Notification === 'undefined') return;

  const NOTIFICATION_MEMORY = 500;
  const seen = new Set<string>();

  const notify = (event: WatchFeedEvent) => {
    if (event.kind !== 'log') return;
    const key = watchEventKey(event);
    if (seen.has(key)) return;
    seen.add(key);
    if (seen.size > NOTIFICATION_MEMORY) seen.clear();
    if (Notification.permission !== 'granted') return;
    try {
      new Notification(t('home.watch.activityTitle'), {
        body: t('home.watch.match', {
          address: formatAddress(event.address),
          block: formatNumber(event.blockNumber),
          tx: event.txHash ?? '',
        }),
        tag: key,
      });
    } catch {
      // A rejected constructor (platform restrictions) must not break
      // anything — the panel's feed still records the event.
    }
  };

  let unsubscribe: (() => void) | null = null;
  let currentChain = 0;
  let chainPoll: ReturnType<typeof setInterval> | null = null;

  const stop = () => {
    unsubscribe?.();
    unsubscribe = null;
    currentChain = 0;
    if (chainPoll !== null) {
      clearInterval(chainPoll);
      chainPoll = null;
    }
  };

  const evaluate = () => {
    if (Notification.permission !== 'granted') {
      stop();
      return;
    }
    chainPoll ??= setInterval(evaluate, 5_000);
    const base = getApiBase();
    const chainId = readRememberedChainId() ?? getPreferredChainId();
    if (base === '' || !(chainId > 0)) {
      unsubscribe?.();
      unsubscribe = null;
      currentChain = 0;
      return;
    }
    if (chainId === currentChain) return;
    unsubscribe?.();
    currentChain = chainId;
    unsubscribe = subscribeWatchEvents(chainId, notify);
  };

  evaluate();
  onApiBaseChange(evaluate);
  if (typeof navigator.permissions?.query === 'function') {
    navigator.permissions
      .query({ name: 'notifications' })
      .then(status => {
        status.addEventListener('change', evaluate);
      })
      .catch(() => undefined);
  }
})();

registerPwa();
