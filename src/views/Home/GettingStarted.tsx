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

export { ONBOARDING_DISMISSED_STORAGE_KEY as ONBOARDING_DISMISSED_KEY };

export const GETTING_STARTED_COMMAND = 'npx my-block-explorer --port 8201';

const GETTING_STARTED_DOCS_URL =
  'https://github.com/wmzy/my-block-explorer/blob/main/docs/INSTALLATION.md';

type GettingStartedVisibility = {
  backendConnected: boolean | null;
  dismissed: boolean;
};

export function shouldShowGettingStarted({
  backendConnected,
  dismissed,
}: GettingStartedVisibility): boolean {
  return backendConnected !== null && !dismissed;
}

export function backendConnectedFromStatus(status: DiscoveryStatus): boolean | null {
  if (status === 'found') return true;
  if (status === 'idle' || status === 'discovering') return null;
  return false;
}

export function readOnboardingDismissed(storage?: GuardedStorage): boolean {
  return readStorageItem(ONBOARDING_DISMISSED_STORAGE_KEY, null, storage) === '1';
}

export function writeOnboardingDismissed(storage?: GuardedStorage): void {
  writeStorageItem(ONBOARDING_DISMISSED_STORAGE_KEY, '1', storage);
}

export function resolveGuideChainPaths(remembered: number | undefined = readRememberedChainId()): {
  blocks: string;
  contracts: string;
} {
  const chainId = remembered ?? getPreferredChainId();
  return { blocks: `/chain/${chainId}/blocks`, contracts: `/chain/${chainId}/contracts` };
}

type GettingStartedProps = {
  onDismiss: () => void;
  backendConnected: boolean;
};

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
