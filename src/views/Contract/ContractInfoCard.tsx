import type { Dispatch, SetStateAction } from 'react';
import { css, cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { getChainName } from '@/config/chains';
import RpcFunctionError from '@/components/RpcFunctionError';
import { Button } from '@/components/ui/Button';
import { InfoGrid, InfoItem } from '@/components/ui/InfoGrid';
import { linkStyle } from '@/components/ui/DataTable';
import { formatBigInt, formatDateTime } from '@/util/format';
import {
  badgeError,
  badgeOk,
  badgeWarn,
  cardStyles,
  noticeBoxError,
  noticeBoxOk,
  cardHeaderStyles,
  infoGridStyles,
} from './styles';
import type { ContractCreationInfo, ContractSource } from './types';
import { PROXY_TYPE_LABELS } from './resolveProxyImplementation';

// Shape of the proxy-kind badge in the info grid; colors come from the
// shared badgeOk family (composed at the JSX site).
const proxyTypeBadgeStyles = css`
  display: inline-block;
  padding: 2px 10px;
  border-radius: 4px;
  font-weight: 600;
  font-size: 13px;
`;

// Shape of the verification status badge; the ok/error/warn colors come
// from the shared badge families (composed at the JSX site).
const statusBadgeStyles = css`
  display: inline-block;
  padding: 4px 8px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 500;
  text-transform: uppercase;
`;

// Unverified guidance cell in the info grid: the Sourcify deep link plus
// the pointer that closes the verify-and-return loop (the backend caches
// unverified lookups for an hour; Force Refresh bypasses it immediately).
const verifyCellStyles = css`
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  text-align: right;

  /* Phone widths: the info rows stack label above value — the unverified
     cell's right alignment would hang off the stacked edge. */
  @media (max-width: 768px) {
    align-items: flex-start;
    text-align: left;
  }
`;

const verifyLinkStyles = css`
  color: var(--haze-color-primary);
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

const verifyHintStyles = css`
  font-size: 12px;
  color: var(--haze-color-text-muted);
  word-break: normal;
`;

// Toggle for the in-page verification panel (the Sourcify deep link's
// sibling in the unverified cell): quiet text-button styling so it reads
// as an alternative path, not a competing primary action.
const verifyInlineButtonStyles = css`
  border: none;
  background: none;
  padding: 0;
  font-size: 12px;
  color: var(--haze-color-primary);
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
`;

// Force Refresh outcome banner inside the contract information card; the
// palette comes from the shared notice families (composed at the JSX
// site), matching the verification status badges above it.
const cacheNoticeStyles = css`
  margin-bottom: 12px;
  font-size: 13px;
`;

// Deep link into Sourcify's verification UI with chain and address
// prefilled (its /widget route reads ?chainId= and ?address=; a chain
// Sourcify does not list degrades to a chain picker there). Mirrors the
// backend's Sourcify server v2 integration in ContractSourceService.
const sourcifyVerifyUrl = (chainId: number, address: string) =>
  `https://verify.sourcify.dev/widget?chainId=${chainId}&address=${address}`;

// A deployment cannot consume zero gas: a 0/'' answer means the RPC/indexer
// did not record the creation receipt — render Unknown instead of a
// confident-looking '0 gas'. Grouping is BigInt-exact (formatBigInt): gas
// is an on-chain integer that can exceed 2^53, and host-locale
// toLocaleString is neither precise nor stable there.
const formatCreationGas = (gasUsed: string): string => {
  try {
    const gas = BigInt(gasUsed);
    return gas > 0n ? `${formatBigInt(gas)} gas` : 'Unknown';
  } catch {
    return 'Unknown';
  }
};

// Friendly provenance labels for the Verification Source row: the raw enum
// values ('sourcify', 'blockscan') read as cryptics. Values the table does
// not know ('manual'/'unknown'/'none' and anything the backend may grow)
// render as-is — honesty over invention.
const VERIFICATION_SOURCE_META: Record<string, { label: string; title: string }> = {
  'sourcify': {
    label: 'Sourcify — independent verification',
    title:
      'Source matched independently by the Sourcify verification service (verify.sourcify.dev)',
  },
  'blockscan': {
    label: 'Blockscan — third-party source cache',
    title:
      'Source served from Blockscan\u2019s cross-explorer cache (vscode.blockscan.com) — not independently verified',
  },
  'manual': {
    label: 'Manual (local trust)',
    title:
      'ABI/source pasted locally and stored in this explorer\u2019s database — a local trust annotation, not cryptographic verification',
  },
  'local-compile': {
    label: 'Local compile — bytecode matched',
    title:
      'Source recompiled locally with the official solc build and matched against the on-chain runtime bytecode (a metadata-hash difference alone was tolerated and reported)',
  },
};

type ContractInfoCardProps = {
  contractSource: ContractSource;
  creationInfo: ContractCreationInfo | null;
  creationLoading: boolean;
  creationError: Error | undefined;
  refetchCreation: () => void;
  refreshing: boolean;
  cacheNotice: { kind: 'ok' | 'error'; text: string } | null;
  verifyPanelOpen: boolean;
  setVerifyPanelOpen: Dispatch<SetStateAction<boolean>>;
  handleClearCache: () => void;
  currentChainId: number;
  address: string;
  isDiamond: boolean;
  diamondFacets: string[];
  onConfigureRpc: () => void;
};

export function ContractInfoCard({
  contractSource,
  creationInfo,
  creationLoading,
  creationError,
  refetchCreation,
  refreshing,
  cacheNotice,
  verifyPanelOpen,
  setVerifyPanelOpen,
  handleClearCache,
  currentChainId,
  address,
  isDiamond,
  diamondFacets,
  onConfigureRpc,
}: ContractInfoCardProps) {
  return (
    <div className={cardStyles}>
      <div className={cardHeaderStyles}>
        <h2>Contract Information</h2>
        <Button
          variant="outline"
          size="sm"
          onClick={handleClearCache}
          disabled={refreshing}
        >
          {refreshing ? 'Refreshing...' : '↻ Force Refresh'}
        </Button>
      </div>
      {cacheNotice && (
        <div
          role="status"
          className={cx(
            cacheNoticeStyles,
            cacheNotice.kind === 'ok' ? noticeBoxOk : noticeBoxError,
          )}
        >
          {cacheNotice.text}
        </div>
      )}
      <InfoGrid className={infoGridStyles}>
        {contractSource.name && (
          <InfoItem label="Contract Name">{contractSource.name}</InfoItem>
        )}
        <InfoItem label="Verification Status">
          <span
            className={cx(
              statusBadgeStyles,
              contractSource.verificationStatus === 'verified'
                ? badgeOk
                : contractSource.verificationStatus === 'partial'
                  ? badgeWarn
                  : badgeError,
            )}
          >
            {contractSource.verificationStatus}
          </span>
        </InfoItem>
        {contractSource.verificationStatus === 'unverified' && (
          <InfoItem label="Verify this contract">
            <span className={verifyCellStyles}>
              <a
                className={verifyLinkStyles}
                href={sourcifyVerifyUrl(currentChainId, address ?? '')}
                target="_blank"
                rel="noopener noreferrer"
              >
                Verify at Sourcify ↗
              </a>
              <button
                type="button"
                className={verifyInlineButtonStyles}
                aria-expanded={verifyPanelOpen}
                onClick={() => setVerifyPanelOpen(open => !open)}
              >
                {verifyPanelOpen ? 'Hide in-page verification' : 'Verify in this page'}
              </button>
              <span className={verifyHintStyles}>
                Verified there? ↻ Force Refresh above pulls it in immediately
              </span>
            </span>
          </InfoItem>
        )}
        {contractSource.verificationSource === 'manual' && (
          <InfoItem label="Local Trust Mark">
            <span className={verifyCellStyles}>
              <button
                type="button"
                className={verifyInlineButtonStyles}
                aria-expanded={verifyPanelOpen}
                onClick={() => setVerifyPanelOpen(open => !open)}
              >
                {verifyPanelOpen ? 'Hide local trust panel' : 'Manage local trust mark'}
              </button>
              <span className={verifyHintStyles}>
                A locally-pasted annotation — manage or remove it in this page
              </span>
            </span>
          </InfoItem>
        )}
        <InfoItem label="Verification Source">
          {(() => {
            const meta = VERIFICATION_SOURCE_META[contractSource.verificationSource];
            return meta ? (
              <span title={meta.title}>{meta.label}</span>
            ) : (
              contractSource.verificationSource
            );
          })()}
        </InfoItem>
        {contractSource.compilerVersion && (
          <InfoItem label="Compiler Version">
            {contractSource.compilerVersion}
            {contractSource.evmVersion && ` (EVM: ${contractSource.evmVersion})`}
          </InfoItem>
        )}
        {contractSource.optimizationEnabled !== undefined && (
          <InfoItem label="Optimization">
            {contractSource.optimizationEnabled ? 'Enabled' : 'Disabled'}
            {contractSource.optimizationRuns && ` (${contractSource.optimizationRuns} runs)`}
          </InfoItem>
        )}
        {contractSource.isProxy && (
          <>
            <InfoItem label="Proxy Type">
              <span className={cx(badgeOk, proxyTypeBadgeStyles)}>
                {PROXY_TYPE_LABELS[contractSource.proxyType ?? 'unknown'] ??
                  contractSource.proxyType?.toUpperCase()}{' '}
                Proxy
              </span>
            </InfoItem>
            {isDiamond ? (
              <InfoItem label="Facets">
                {diamondFacets.map((facet, index) => (
                  <div key={facet}>
                    <TypedLink
                      className={linkStyle}
                      to={`/chain/${currentChainId}/contract/${facet}`}
                    >
                      {index === 0 && contractSource.implementationContract?.name
                        ? `${contractSource.implementationContract.name} (${facet})`
                        : facet}
                    </TypedLink>
                  </div>
                ))}
              </InfoItem>
            ) : (
              contractSource.implementationAddress && (
                <InfoItem label="Implementation">
                  <TypedLink
                    className={linkStyle}
                    to={`/chain/${currentChainId}/contract/${contractSource.implementationAddress}`}
                  >
                    {contractSource.implementationContract?.name
                      ? `${contractSource.implementationContract.name} (${contractSource.implementationAddress})`
                      : contractSource.implementationAddress}
                  </TypedLink>
                </InfoItem>
              )
            )}
          </>
        )}

        {/* Contract Creation Information */}
        {creationInfo && (
          <>
            <InfoItem label="Creation Transaction">
              <TypedLink
                className={linkStyle}
                to={`/chain/${currentChainId}/tx/${creationInfo.txHash}`}
              >
                {creationInfo.txHash}
              </TypedLink>
            </InfoItem>
            <InfoItem label="Creation Block">
              <TypedLink
                className={linkStyle}
                to={`/chain/${currentChainId}/block/${creationInfo.blockNumber}`}
              >
                #{creationInfo.blockNumber}
              </TypedLink>
            </InfoItem>
            <InfoItem label="Creator">
              <TypedLink
                className={linkStyle}
                to={`/chain/${currentChainId}/address/${creationInfo.creator}`}
              >
                {creationInfo.creator}
              </TypedLink>
            </InfoItem>
            <InfoItem label="Creation Time">
              {formatDateTime(creationInfo.timestamp * 1000)}
            </InfoItem>
            <InfoItem label="Gas Used">
              {(() => {
                const gasLabel = formatCreationGas(creationInfo.gasUsed);
                return (
                  <span
                    title={
                      gasLabel === 'Unknown'
                        ? 'Creation gas not recorded by the indexer'
                        : undefined
                    }
                  >
                    {gasLabel}
                  </span>
                );
              })()}
            </InfoItem>
          </>
        )}

        {creationLoading && (
          <InfoItem label="Creation Info">Loading...</InfoItem>
        )}

        {/* RPC error notice */}
        {creationError && (
          <RpcFunctionError
            functionName="getContractCreationInfo"
            chainId={currentChainId}
            chainName={getChainName(currentChainId)}
            error={creationError.message}
            onConfigureRpc={onConfigureRpc}
            onRetry={refetchCreation}
          />
        )}
      </InfoGrid>
    </div>
  );
}
