import { useRouter } from '@native-router/react';
import { cx } from '@linaria/core';
import { useDevNode } from '@/services/devNode';
import { t, useLocale } from '@/i18n';
import { goTo } from './goTo';
import { navLinks, navLink, navLinkMuted, navDivider } from './styles/bar';

export function NavLinks({ currentChainId }: { currentChainId: number }) {
  // @native-router's <View> returns the cached route element, so a route page does not
  // re-render from the root's locale subscription alone — localized components subscribe.
  useLocale();
  const router = useRouter();
  const devProbe = useDevNode(currentChainId);
  const showDevEntry = devProbe.probe?.status === 'dev';

  return (
    <div className={navLinks}>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/blocks`)}
      >
        {t('nav.blocks')}
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/transactions`)}
      >
        {t('nav.transactions')}
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/pending`)}
      >
        {t('nav.pending')}
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/broadcast`)}
      >
        {t('nav.broadcast')}
      </button>
      {showDevEntry && (
        <button
          type="button"
          className={navLink}
          onClick={() => goTo(router, `/chain/${currentChainId}/dev`)}
        >
          {t('nav.dev')}
        </button>
      )}
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/contracts`)}
      >
        {t('nav.contracts')}
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/tokens`)}
      >
        {t('nav.tokens')}
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/charts`)}
      >
        {t('nav.charts')}
      </button>
      <button type="button" className={navLink} onClick={() => goTo(router, '/tools')}>
        {t('nav.tools')}
      </button>
      <button type="button" className={navLink} onClick={() => goTo(router, '/help')}>
        {t('nav.help')}
      </button>
      <span className={navDivider} data-testid="nav-admin-divider" aria-hidden="true" />
      <button
        type="button"
        className={cx(navLink, navLinkMuted)}
        aria-label={t('nav.sqlAria')}
        onClick={() => goTo(router, '/sql')}
      >
        {t('nav.sql')}
      </button>
      <button
        type="button"
        className={cx(navLink, navLinkMuted)}
        aria-label={t('nav.opsAria')}
        onClick={() => goTo(router, '/ops')}
      >
        {t('nav.ops')}
      </button>
    </div>
  );
}
