import { useState, useEffect, useRef } from 'react';
import { css, cx } from '@linaria/core';
import { useControl } from 'react-use-control';
import { getChainName, isChainSupported } from '@/config/chains';
import { getExternalToolLinks } from '@/config/externalTools';
import TopNavigation from '@/components/TopNavigation';
import RpcConfig from '@/components/RpcConfig';
import { ExternalLinks } from '@/components/ui/ExternalLinks';
import { BackendOfflineState } from '@/components/ui/ErrorState';
import { CoverageBadge } from '@/components/ui/CoverageBadge';
import { LoadingState } from '@/components/ui/LoadingState';
import { post, isBackendUnreachable } from '@/util/http';
import { ApiError } from '@/util/apiError';
import { chainRedirect } from '@/views/chainNav';
import { UnsupportedChainState } from '@/views/Home/UnsupportedChainState';
import { CustomAbiPanel } from './CustomAbiPanel';
import { errorStyles, noticeBoxError } from './styles';
import { ContractInfoCard } from './ContractInfoCard';
import { ContractNotices } from './ContractNotices';
import { ContractTabBar } from './ContractTabBar';
import { ContractTabPanels } from './ContractTabPanels';
import { ContractVerificationPanels } from './ContractVerificationPanels';
import { NotAContractState } from './ContractPageStates';
import { ProxyDetectionCard } from './ProxyDetectionCard';
import { deriveAbiState } from './abiState';
import { useContractPageData } from './useContractPageData';
import { useContractRouteState } from './useContractRouteState';
import { useStoredCustomAbi } from './useStoredCustomAbi';

const pageStyles = css`
  max-width: 1200px;
  margin: 0 auto;
  padding: 20px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;

  /* Phone widths: trade page gutters for content width (mono hashes and
     code blocks need every pixel at 375px). */
  @media (max-width: 768px) {
    padding: 12px;
  }
`;

// tests/unit/responsiveLayout.test.tsx pins the mobile rules of the page
// shell (the tab-strip scroller below and the breakable address chip
// here) to THIS file's source — keep both style blocks in this file.
const headerStyles = css`
  margin-bottom: 30px;

  h1 {
    font-size: 24px;
    margin: 0 0 8px 0;
    color: var(--haze-color-text);
  }

  .chain-info {
    color: var(--haze-color-text-muted);
    font-size: 14px;
  }

  .address {
    font-family:
      'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace;
    background: var(--haze-color-bg-subtle);
    padding: 4px 8px;
    border-radius: 4px;
    font-size: 14px;
  }

  @media (max-width: 768px) {
    h1 {
      font-size: 20px;
    }

    .address {
      display: inline-block;
      max-width: 100%;
      word-break: break-all;
    }
  }
`;

// Cross-verification links sit directly under the page header: always
// reachable, including while the source is still loading or errored (the
// previous spot lived inside the loaded contract-source card).
const headerExternalLinks = css`
  margin-top: 8px;
`;

// Page-level coverage badge row: sits under the page header (after the
// cross-verification links) — one aggregated honesty chip; the per-source
// explanations expand from its ⓘ affordance.
const coverageBadgeStyles = css`
  margin: 8px 0 16px;
`;

const tabsStyles = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid var(--haze-color-border);
  margin-bottom: 20px;

  .tabs-left {
    display: flex;
  }

  .tab {
    padding: 12px 20px;
    background: none;
    border: none;
    cursor: pointer;
    font-size: 14px;
    color: var(--haze-color-text-muted);
    border-bottom: 2px solid transparent;
    transition: all 0.2s;
    white-space: nowrap;

    &:hover {
      color: var(--haze-color-text);
    }

    &.active {
      color: var(--haze-color-primary);
      border-bottom-color: var(--haze-color-primary);
    }
  }

  /* Narrow screens: five tabs never fit a phone row — the tab strip gets
     its own horizontal scroll (labels never squeeze or wrap mid-word) and
     the proxy toggle stacks underneath. */
  @media (max-width: 768px) {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;

    .tabs-left {
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }

    .tab {
      padding: 10px 12px;
    }
  }
`;

// Renders under both /chain/:chainId/contract/:address and its /events
// subpath (same view per the route table); the subpath only changes the
// default tab when ?tab= is absent.
export default function Contract() {
  const [refreshing, setRefreshing] = useState(false);
  // Visible outcome of the last Force Refresh: success notice or failure
  // reason (403 gets the admin-token pointer). Null until one exists.
  const [cacheNotice, setCacheNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  // Increments to focus + scroll the custom ABI panel's textarea (the
  // unlock pointers rendered by the locked ABI/Interact tabs).
  const [abiFocusSignal, setAbiFocusSignal] = useState(0);
  // Session-only dismissal of the shadowed-custom-ABI notice: Keep hides
  // the banner without touching the stored paste (view state is enough —
  // a fresh mount or contract switch may legitimately re-show it).
  const [shadowNoticeDismissed, setShadowNoticeDismissed] = useState(false);
  // Whether the in-page Sourcify verification panel (unverified contracts
  // only) is expanded. Session view state: the panel is an on-demand
  // affordance, not a URL-worthy tab.
  const [verifyPanelOpen, setVerifyPanelOpen] = useState(false);
  const [, setShowRpcConfig, rpcConfigControl] = useControl<boolean>(null, false);
  const [contractTarget, setContractTarget] = useState<'proxy' | 'impl'>('impl');

  const {
    chainId,
    address,
    currentChainId,
    router,
    setSearch,
    tabFromUrl,
    revokeIntent,
    svParam,
    activeTab,
    setActiveTab,
    handleStoragePathChange,
  } = useContractRouteState();

  // The proxy/implementation toggle is per-contract view state, but the route
  // reuses this component across contracts. A 'proxy' selection made on one
  // contract silently followed the user to the next address (where it decides
  // which layout address the Storage tab reads). Render-phase resync.
  const contractIdentity = `${chainId}:${address}`;
  const contractIdentityRef = useRef(contractIdentity);
  if (contractIdentityRef.current !== contractIdentity) {
    contractIdentityRef.current = contractIdentity;
    setContractTarget('impl');
  }

  const { customAbiRaw, handleApplyCustomAbi, handleClearCustomAbi } = useStoredCustomAbi(
    currentChainId,
    address ?? '',
  );

  const {
    contractSource,
    creationInfo,
    loading,
    error,
    sourceError,
    refetchSource,
    creationLoading,
    creationError,
    refetchCreation,
    handleRetryConnection,
    retryingConnection,
    isNotAContractState,
    contractCoverage,
  } = useContractPageData({
    chainId: currentChainId,
    address: address ?? '',
    activeTab,
    contractTarget,
  });

  // Chain switches replace the current entry via the shared Wave A helper,
  // keeping the address param so the same contract reloads on the target
  // chain without pushing a history entry.
  const handleChainChange = (newChainId: number) =>
    chainRedirect(router, newChainId, `/contract/${address ?? ''}`, { replace: true });

  const isProxy = contractSource?.isProxy && !!contractSource?.implementationContract;

  // EIP-2535 diamond facets from a fresh Sourcify fetch (the list is
  // ephemeral — cache hits read it back undefined; see the backend type).
  // More than one facet means the single Implementation row must not
  // masquerade as the whole diamond.
  const diamondFacets = (contractSource?.implementationAddresses ?? []).filter(
    (facet): facet is string => !!facet,
  );
  const isDiamond = diamondFacets.length > 1;

  // On-chain proxy probe gate: fire only when no server-side proxy data
  // exists — no implementation address, no facet list, and nothing the
  // verification services have already ruled on (verified payloads). A
  // backend-flagged proxy whose implementation could not be resolved
  // (isProxy without an address) still gets the on-chain second chance.
  const serverKnowsImplementation =
    !!contractSource?.implementationAddress || diamondFacets.length > 0;
  const proxyProbeEnabled =
    !!contractSource &&
    contractSource.verificationStatus !== 'verified' &&
    !serverKnowsImplementation;

  const {
    serverAbiUnavailable,
    implNotVerifiedTier,
    effectiveABI,
    customAbiActive,
    customAbiShadowed,
    abiLocked,
    abiHasEvents,
    implViewLocked,
  } = deriveAbiState({
    contractSource,
    isProxy,
    contractTarget,
    customAbiRaw,
  });

  useEffect(() => {
    if (contractSource?.isProxy && contractSource?.implementationContract && !tabFromUrl) {
      // Proxies default to the Interact tab once their layout is known —
      // unless the Implementation view would land locked (unverified
      // implementation, nothing pasted): Interact would greet the user
      // with a dead unlock pointer, so Events (always queryable) keeps
      // real content on screen. Written with replace: this is a
      // programmatic default, not a user navigation — it must not push a
      // history entry the user never made.
      // Functional form: keep sibling search params (?revoke= survives the
      // proxy default-tab rewrite).
      void setSearch(prev => ({ ...prev, tab: implViewLocked ? 'events' : 'interact' }), {
        replace: true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- proxies default to the interact tab once their layout is known
  }, [contractSource]);

  // The route reuses this component across chains/addresses (params change
  // without a remount): per-contract view state resets here — the
  // custom-ABI re-read lives in useStoredCustomAbi.
  useEffect(() => {
    // A notice from the previous contract never carries over.
    setCacheNotice(null);
    // A fresh contract deserves a fresh shadow notice if its paste is
    // shadowed too.
    setShadowNoticeDismissed(false);
    // Nor an open verification panel from the previous contract.
    setVerifyPanelOpen(false);
  }, [currentChainId, address]);

  const handleClearCache = async () => {
    if (!chainId || !address) return;

    setRefreshing(true);
    setCacheNotice(null);

    try {
      await post(`/api/chains/${currentChainId}/contracts/${address}/clear-cache`, {});
      await refetchSource();
      await refetchCreation();
      setCacheNotice({ kind: 'ok', text: 'Cache cleared — reloading source' });
    } catch (err) {
      console.error('Failed to clear cache:', err);
      setCacheNotice({
        kind: 'error',
        text:
          err instanceof ApiError && err.status === 403
            ? 'Requires admin token — set it via ⚙️ RPC → Admin token. The server must have ADMIN_TOKEN configured.'
            : 'Failed to clear cache — the explorer API is unreachable or returned an error.',
      });
    } finally {
      setRefreshing(false);
    }
  };

  if (!chainId || !address) {
    return (
      <>
        <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
        <div className={pageStyles}>
          <div className={cx(noticeBoxError, errorStyles)}>Invalid contract address or chain ID</div>
        </div>
      </>
    );
  }

  if (!isChainSupported(currentChainId)) {
    return (
      <>
        <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
        <div className={pageStyles}>
          {/* Same recovery state as Home/Blocks: the deep link names a
              chain this explorer has no configuration for, so offer the
              deterministic CTAs instead of a bare error dead end. */}
          <UnsupportedChainState chainId={currentChainId} />
        </div>
      </>
    );
  }

  return (
    <>
      <TopNavigation currentChainId={currentChainId} onChainChange={handleChainChange} />
      <div className={pageStyles}>
        <div className={headerStyles}>
          <h1>Contract Source Code</h1>
          <div className="chain-info">
            {getChainName(currentChainId)} •<span className="address">{address}</span>
          </div>
          {address && (
            <ExternalLinks
              links={getExternalToolLinks(currentChainId, address)}
              className={headerExternalLinks}
            />
          )}
        </div>

        {/* One aggregated coverage chip above the cards: per-source
            explanations expand from its ⓘ affordance; the event-driven
            notices below (custom-ABI, diamond) stay inline. Hidden only on
            the not-a-contract guidance card, where there is no data page
            to summarize. */}
        {!isNotAContractState && (
          <CoverageBadge
            level={contractCoverage.level}
            label={contractCoverage.label}
            detail={contractCoverage.detail}
            className={coverageBadgeStyles}
          />
        )}

        {loading && <LoadingState message="Loading contract information..." />}

        {isNotAContractState ? (
          // P1-2: the backend reports this address carries no code (C-1
          // contract) — a dedicated state with the address-page link beats
          // the generic error strip for a navigable dead end.
          <NotAContractState chainId={currentChainId} address={address} />
        ) : sourceError && isBackendUnreachable(sourceError) ? (
          <BackendOfflineState
            onRetryConnection={() => void handleRetryConnection()}
            retryConnectionPending={retryingConnection}
          />
        ) : (
          error && (
            <div className={cx(noticeBoxError, errorStyles)}>
              Error:
              {error}
            </div>
          )
        )}

        {contractSource && (
          <>
            <ContractInfoCard
              contractSource={contractSource}
              creationInfo={creationInfo}
              creationLoading={creationLoading}
              creationError={creationError}
              refetchCreation={refetchCreation}
              refreshing={refreshing}
              cacheNotice={cacheNotice}
              verifyPanelOpen={verifyPanelOpen}
              setVerifyPanelOpen={setVerifyPanelOpen}
              handleClearCache={handleClearCache}
              currentChainId={currentChainId}
              address={address}
              isDiamond={isDiamond}
              diamondFacets={diamondFacets}
              onConfigureRpc={() => setShowRpcConfig(true)}
            />

            {/* On-chain proxy detection (unverified contracts only, see the
                proxyProbeEnabled gate): probes lazily on mount and renders
                nothing unless a proxy was detected, so verified pages and
                probe misses keep their exact layout. */}
            <ProxyDetectionCard
              chainId={currentChainId}
              address={address}
              enabled={proxyProbeEnabled}
            />

            <ContractVerificationPanels
              contractSource={contractSource}
              currentChainId={currentChainId}
              address={address}
              verifyPanelOpen={verifyPanelOpen}
              refetchSource={refetchSource}
            />

            <ContractNotices
              customAbiShadowed={customAbiShadowed}
              shadowNoticeDismissed={shadowNoticeDismissed}
              setShadowNoticeDismissed={setShadowNoticeDismissed}
              handleClearCustomAbi={handleClearCustomAbi}
              isDiamond={isDiamond}
              diamondFacets={diamondFacets}
            />

            <ContractTabBar
              className={tabsStyles}
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              isProxy={isProxy}
              contractTarget={contractTarget}
              setContractTarget={setContractTarget}
              effectiveABI={effectiveABI}
              abiHasEvents={abiHasEvents}
              customAbiActive={customAbiActive}
              customAbiShadowed={customAbiShadowed}
              handleClearCustomAbi={handleClearCustomAbi}
            />

            {/* Paste-ABI unlock: shown whenever the server has no usable ABI.
                The note's tier matches the unlock hints — an unverified
                implementation is not "no ABI anywhere" while the proxy's
                own ABI is on the server. */}
            {serverAbiUnavailable && (
              <CustomAbiPanel
                storedRaw={customAbiRaw ?? ''}
                onApply={handleApplyCustomAbi}
                onClear={handleClearCustomAbi}
                focusSignal={abiFocusSignal}
                unlockReason={implNotVerifiedTier ? 'impl-unverified' : 'no-server-abi'}
              />
            )}

            <ContractTabPanels
              activeTab={activeTab}
              contractSource={contractSource}
              contractTarget={contractTarget}
              setContractTarget={setContractTarget}
              isProxy={isProxy}
              customAbiRaw={customAbiRaw}
              customAbiActive={customAbiActive}
              effectiveABI={effectiveABI}
              serverAbiUnavailable={serverAbiUnavailable}
              abiLocked={abiLocked}
              implNotVerifiedTier={implNotVerifiedTier}
              abiHasEvents={abiHasEvents}
              creationInfo={creationInfo}
              currentChainId={currentChainId}
              address={address}
              svParam={svParam}
              handleStoragePathChange={handleStoragePathChange}
              setAbiFocusSignal={setAbiFocusSignal}
              revokeIntent={revokeIntent}
            />
          </>
        )}

        {/* RPC configuration dialog */}
        <RpcConfig
          open={rpcConfigControl}
          chainId={currentChainId}
          onConfigSaved={() => {
            refetchCreation();
          }}
        />
      </div>
    </>
  );
}
