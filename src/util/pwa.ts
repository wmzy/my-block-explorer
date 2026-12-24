import { toast } from 'haze-ui';
import { t } from '@/i18n';

function offerReload(worker: ServiceWorker): void {
  let reloaded = false;
  const onControllerChange = () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', onControllerChange, { once: true });
  toast.info(t('toast.updateReady'), {
    title: t('toast.updateTitle'),
    duration: 0,
    action: {
      label: t('toast.reload'),
      onClick: () => worker.postMessage({ type: 'SKIP_WAITING' }),
    },
  });
}

export function registerPwa(): void {
  if (!import.meta.env.PROD) return;
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  const swUrl = `${import.meta.env.BASE_URL}sw.js`;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(swUrl)
      .then(registration => {
        let watched: ServiceWorker | null = null;
        const watchInstalling = () => {
          const installing = registration.installing;
          if (!installing || installing === watched) return;
          watched = installing;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              offerReload(installing);
            }
          });
        };
        registration.addEventListener('updatefound', watchInstalling);
        watchInstalling();
      })
      .catch(() => {
        // Enhancement only — never surface.
      });
  });
}
