// First-run onboarding card: a compact three-step walkthrough (pick a
// network → explore → read the data honestly) plus the three run modes
// (see docs/INSTALLATION.md "Three ways to run it"). Mounted by the
// Landing view at '/': on the first SETTLED visit (backend found or not)
// that is not dismissed, Landing holds its chain redirect so the card is
// actually readable; dismissal releases the redirect. It used to require
// "no backend", which meant the degraded path got the best onboarding
// while the recommended one-origin `npx` user landed on Home with zero
// orientation. The card itself is presentational — visibility lives in
// the pure helpers below so the matrix is unit-testable.
import { css, cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { CopyButton, copyButtonBase } from '@/components/ui/CopyButton';
import {
  readStorageItem,
  writeStorageItem,
  type GuardedStorage,
} from '@/util/storageAccess';
import { ONBOARDING_DISMISSED_STORAGE_KEY } from '@/util/storageKeys';
import type { DiscoveryStatus } from '@/hooks/useAutoDiscovery';
import { getPreferredChainId, readRememberedChainId } from './Landing';

// Canonical literal lives in the manifest (util/storageKeys.ts);
// re-exported so existing consumers keep this import point.
export { ONBOARDING_DISMISSED_STORAGE_KEY as ONBOARDING_DISMISSED_KEY };

// The command the setup ecosystem agrees on (SetupRequiredScreen's npx
// tab shows the same string); single-sourced here for the Copy button
// and the tests that pin it.
export const GETTING_STARTED_COMMAND = 'npx my-block-explorer --port 8201';

export const GETTING_STARTED_DOCS_URL =
  'https://github.com/wmzy/my-block-explorer/blob/main/docs/INSTALLATION.md';

export type GettingStartedVisibility = {
  /** null while discovery is still running — the card must not flash. */
  backendConnected: boolean | null;
  dismissed: boolean;
};

// Pure visibility derivation: the guide shows on the first visit where
// discovery has SETTLED (connected true or false — null means still
// scanning, which must not flash the card) until the persistent dismissal
// flag is set.
export function shouldShowGettingStarted({
  backendConnected,
  dismissed,
}: GettingStartedVisibility): boolean {
  return backendConnected !== null && !dismissed;
}

// Maps the discovery lifecycle onto the tri-state the visibility rule
// needs: 'found' → connected, 'idle'/'discovering' → still unknown (the
// DiscoveryGate keeps children unmounted while scanning, so Landing only
// ever sees the settled states — null is the belt-and-suspenders path),
// 'not-found'/'error' → no backend either way.
export function backendConnectedFromStatus(status: DiscoveryStatus): boolean | null {
  if (status === 'found') return true;
  if (status === 'idle' || status === 'discovering') return null;
  return false;
}

// Storage helpers isolated for testability (injectable storage — the
// object flows into the guarded helpers in util/storageAccess.ts, so a
// double gets the same treatment as the real global). A read failure
// degrades to "not dismissed" — storage-unavailable browsers keep seeing
// the guide rather than having it vanish permanently.
export function readOnboardingDismissed(storage?: GuardedStorage): boolean {
  return readStorageItem(ONBOARDING_DISMISSED_STORAGE_KEY, null, storage) === '1';
}

export function writeOnboardingDismissed(storage?: GuardedStorage): void {
  writeStorageItem(ONBOARDING_DISMISSED_STORAGE_KEY, '1', storage);
}

// Step 2's chain destinations: the remembered chain when one is valid,
// else the preferred entry chain — the exact resolution the '/' landing
// redirect performs (readRememberedChainId already rejects malformed and
// unsupported ids), so the card can never point at a chain the app
// itself would not open. Injecting the remembered id keeps the rule
// unit-testable without touching localStorage.
export function resolveGuideChainPaths(remembered: number | undefined = readRememberedChainId()): {
  blocks: string;
  contracts: string;
} {
  const chainId = remembered ?? getPreferredChainId();
  return { blocks: `/chain/${chainId}/blocks`, contracts: `/chain/${chainId}/contracts` };
}

// Note on the ./Landing import above: Landing imports this card, so the
// two modules form a cycle. It is safe by construction — both sides only
// touch each other's exports at render time, and the borrowed helpers
// are hoisted function declarations, never module-eval-time values.

type GettingStartedProps = {
  /** Persist the dismissal flag and hide the card. */
  onDismiss: () => void;
  /**
   * Whether a backend was found. Decides the subtitle only — the guide now
   * shows on every first settled visit, so it must not claim "no local
   * backend detected" inside a connected one-origin session.
   */
  backendConnected: boolean;
};

// One line per run mode — the honest summary of what each mode gets
// (details and verification live in docs/INSTALLATION.md). Names are
// pinned by the tests so the copy cannot silently drift from the docs.
const RUN_MODES = [
  {
    name: 'RPC-only (no backend)',
    description:
      'Browse blocks, transactions, balances, gas and charts straight from public RPCs — nothing to install.',
  },
  {
    name: 'Local backend',
    description:
      'One local command also unlocks event indexing, labels, verified contracts and storage layouts.',
  },
  {
    name: 'Shared deployment',
    description:
      'Serve one backend to many browsers with ADMIN_TOKEN, a CORS allowlist and Docker.',
  },
] as const;

const containerStyle = css`
  /* Same full-viewport overlay as the SetupRequiredScreen this card sits
     beside in the first-run flow (the degraded-mode banner stays on top of
     both — established gate z-ordering). The container SCROLLS and top-
     aligns its child: the card is taller than a laptop viewport, and the
     old fixed+center pair pushed the header (including the dismiss button)
     above the screen where no scroll could reach it. */
  position: fixed;
  inset: 0;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: var(--haze-space-4);
  overflow-y: auto;
  background: var(--haze-color-bg);
`;

const contentWrapperStyle = css`
  width: 100%;
  max-width: 560px;
  /* Auto margins center the card when it fits and collapse to zero when it
     does not, so the top is always reachable. */
  margin: auto;
`;

const cardContentStyle = css`
  padding: var(--haze-space-8);
`;

const headerRowStyle = css`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--haze-space-4);
  margin-bottom: var(--haze-space-6);
`;

const titleStyle = css`
  font-size: var(--haze-text-2xl, 24px);
  font-weight: var(--haze-weight-bold);
  color: var(--haze-color-text);
  margin: 0 0 var(--haze-space-2) 0;
  letter-spacing: -0.02em;
`;

const subtitleStyle = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
  margin: 0;
  line-height: var(--haze-leading-relaxed);
`;

const closeStyle = css`
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: var(--haze-radius-sm);
  background: transparent;
  color: var(--haze-color-text-secondary);
  font-size: var(--haze-text-lg);
  line-height: 1;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    background: var(--haze-color-bg-muted);
    color: var(--haze-color-text);
  }
`;

// Three-step walkthrough: the numbers come from a CSS counter on the
// ordered list, so the markup stays a plain <ol>/<li> pair for assistive
// tech while each step reads as a numbered row.
const stepsStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-3);
  list-style: none;
  counter-reset: step;
  margin: 0 0 var(--haze-space-6) 0;
  padding: 0;
`;

const stepItemStyle = css`
  display: flex;
  align-items: flex-start;
  gap: var(--haze-space-3);
  padding: var(--haze-space-3) var(--haze-space-4);
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  counter-increment: step;

  &::before {
    content: counter(step);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 22px;
    height: 22px;
    margin-top: 1px;
    border-radius: var(--haze-radius-full);
    background: var(--haze-color-primary-subtle);
    color: var(--haze-color-primary);
    font-size: var(--haze-text-xs);
    font-weight: var(--haze-weight-semibold);
  }
`;

const stepBodyStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  min-width: 0;
`;

const stepTitleStyle = css`
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text);
`;

const stepTextStyle = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
  line-height: var(--haze-leading-relaxed);
  margin: 0;
`;

const stepLinkStyle = css`
  color: var(--haze-color-primary);
  font-size: var(--haze-text-sm);
`;

// Section heading above the run-mode list — one size step under the card
// title, same muted color family as the mode descriptions.
const sectionHeadingStyle = css`
  font-size: var(--haze-text-base, 16px);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text);
  margin: 0 0 var(--haze-space-3) 0;
`;

const modesStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-3);
  list-style: none;
  margin: 0 0 var(--haze-space-6) 0;
  padding: 0;
`;

const modeItemStyle = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-1);
  padding: var(--haze-space-3) var(--haze-space-4);
  background: var(--haze-color-bg-subtle);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
`;

const modeNameStyle = css`
  font-size: var(--haze-text-sm);
  font-weight: var(--haze-weight-semibold);
  color: var(--haze-color-text);
`;

const modeDescriptionStyle = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
  line-height: var(--haze-leading-relaxed);
`;

const commandRowStyle = css`
  display: flex;
  align-items: center;
  gap: var(--haze-space-3);
  margin-bottom: var(--haze-space-6);
`;

// Standard bordered copy chrome (copyButtonBase) with this row's size
// delta — the shared CopyButton owns the label swap.
const copyButtonStyle = cx(
  copyButtonBase,
  css`
    font-size: var(--haze-text-sm);
    flex-shrink: 0;
  `,
);

const commandStyle = css`
  flex: 1;
  min-width: 0;
  padding: var(--haze-space-2) var(--haze-space-3);
  background: var(--haze-color-bg-muted);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  font-family: var(--haze-font-mono, monospace);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
  overflow-x: auto;
  white-space: nowrap;
`;

const footerRowStyle = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--haze-space-3);
`;

const docsStyle = css`
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);

  a {
    color: var(--haze-color-primary);
  }
`;

export function GettingStarted({ onDismiss, backendConnected }: GettingStartedProps) {
  // Step 2 resolves once per render through the shared landing rule —
  // remembered chain when valid, preferred entry chain otherwise. Never
  // a guessed chain id.
  const { blocks: blocksPath, contracts: contractsPath } = resolveGuideChainPaths();

  return (
    <div className={containerStyle}>
      <div className={contentWrapperStyle}>
        <Card>
          <CardContent className={cardContentStyle}>
            <div className={headerRowStyle}>
              <div>
                <h1 className={titleStyle}>Get started in three steps</h1>
                <p className={subtitleStyle}>
                  {backendConnected
                    ? 'Connected to your local backend — the indexed features (event ranges, labels, cached sources, deep scans) are available.'
                    : 'No local backend detected yet — the explorer is already browsing your chain through its public RPC. A local backend adds the indexed features.'}
                </p>
              </div>
              {/* Same dismiss path as "Don't show again": one mechanism,
                  both controls persist the flag. */}
              <button
                type="button"
                className={closeStyle}
                aria-label="Close getting started"
                onClick={onDismiss}
              >
                ×
              </button>
            </div>

            <ol className={stepsStyle}>
              <li className={stepItemStyle}>
                <div className={stepBodyStyle}>
                  <span className={stepTitleStyle}>Pick a network</span>
                  <p className={stepTextStyle}>
                    Use the chain selector in the top bar — your last choice is remembered for the
                    next visit, and custom chains are added from the same menu.
                  </p>
                </div>
              </li>
              <li className={stepItemStyle}>
                <div className={stepBodyStyle}>
                  <span className={stepTitleStyle}>Explore</span>
                  <p className={stepTextStyle}>
                    Browse the{' '}
                    <TypedLink to={blocksPath} className={stepLinkStyle}>
                      latest blocks
                    </TypedLink>{' '}
                    or the{' '}
                    <TypedLink to={contractsPath} className={stepLinkStyle}>
                      contracts directory
                    </TypedLink>{' '}
                    on your chain.
                  </p>
                </div>
              </li>
              <li className={stepItemStyle}>
                <div className={stepBodyStyle}>
                  <span className={stepTitleStyle}>Read the data honestly</span>
                  <p className={stepTextStyle}>
                    This explorer separates live RPC data from cached, discovered and sampled data —
                    every page says which is which with a coverage chip. Check the chip before you
                    trust a number.
                  </p>
                  <TypedLink to="/about/coverage" className={stepLinkStyle}>
                    What do the coverage levels mean?
                  </TypedLink>
                </div>
              </li>
            </ol>

            <h2 className={sectionHeadingStyle}>Three ways to run this explorer</h2>
            <ul className={modesStyle}>
              {RUN_MODES.map(mode => (
                <li key={mode.name} className={modeItemStyle}>
                  <span className={modeNameStyle}>{mode.name}</span>
                  <span className={modeDescriptionStyle}>{mode.description}</span>
                </li>
              ))}
            </ul>

            <div className={commandRowStyle}>
              <code className={commandStyle}>{GETTING_STARTED_COMMAND}</code>
              <CopyButton
                text={GETTING_STARTED_COMMAND}
                label="Copy"
                className={copyButtonStyle}
              />
            </div>

            <div className={footerRowStyle}>
              <span className={docsStyle}>
                Full setup guide:{' '}
                <a href={GETTING_STARTED_DOCS_URL} target="_blank" rel="noreferrer">
                  docs/INSTALLATION.md
                </a>
              </span>
              <Button variant="secondary" size="sm" onClick={onDismiss}>
                Don't show again
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
