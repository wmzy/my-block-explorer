import { useRouter } from '@native-router/react';
import { cx } from '@linaria/core';
import { useDevNode } from '@/services/devNode';
import { goTo } from './goTo';
import { navLinks, navLink, navLinkMuted, navDivider } from './styles/bar';

export function NavLinks({ currentChainId }: { currentChainId: number }) {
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
        Blocks
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/transactions`)}
      >
        Transactions
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/pending`)}
      >
        Pending
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/broadcast`)}
      >
        Broadcast
      </button>
      {showDevEntry && (
        <button
          type="button"
          className={navLink}
          onClick={() => goTo(router, `/chain/${currentChainId}/dev`)}
        >
          Dev
        </button>
      )}
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/contracts`)}
      >
        Contracts
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/tokens`)}
      >
        Tokens
      </button>
      <button
        type="button"
        className={navLink}
        onClick={() => goTo(router, `/chain/${currentChainId}/charts`)}
      >
        Charts
      </button>
      <button type="button" className={navLink} onClick={() => goTo(router, '/tools')}>
        Tools
      </button>
      <button type="button" className={navLink} onClick={() => goTo(router, '/help')}>
        Help
      </button>
      <span className={navDivider} data-testid="nav-admin-divider" aria-hidden="true" />
      <button
        type="button"
        className={cx(navLink, navLinkMuted)}
        aria-label="SQL console (admin)"
        onClick={() => goTo(router, '/sql')}
      >
        SQL
      </button>
      <button
        type="button"
        className={cx(navLink, navLinkMuted)}
        aria-label="Ops overview (admin)"
        onClick={() => goTo(router, '/ops')}
      >
        Ops
      </button>
    </div>
  );
}
