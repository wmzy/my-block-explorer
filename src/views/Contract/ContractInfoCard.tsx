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
import { ProxyConflictWarning } from './ProxyDetectionCard';

const proxyTypeBadgeStyles = css`
  display: inline-block;
  padding: 2px 10px;
  border-radius: 4px;
  font-weight: 600;
  font-size: 13px;
`;

const statusBadgeStyles = css`
  display: inline-block;
  padding: 4px 8px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 500;
  text-transform: uppercase;
`;

const verifyCellStyles = css`
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  text-align: right;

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

const cacheNoticeStyles = css`
  margin-bottom: 12px;
  font-size: 13px;
`;

const proxyTypeBadgeLabel = (proxyType: ContractSource['proxyType']): string =>
  proxyType === 'eip7702'
    ? PROXY_TYPE_LABELS.eip7702
    : `${PROXY_TYPE_LABELS[proxyType ?? 'unknown'] ?? proxyType?.toUpperCase()} Proxy`;

const sourcifyVerifyUrl = (chainId: number, address: string) =>
  `https://verify.sourcify.dev/widget?chainId=${chainId}&address=${address}`;

const formatCreationGas = (gasUsed: string): string => {
  try {
    const gas = BigInt(gasUsed);
    return gas > 0n ? `${formatBigInt(gas)} gas` : 'Unknown';
  } catch {
    return 'Unknown';
  }
};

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
  'artifact': {
    label: 'Build artifact — bytecode matched',
    title:
      'Source auto-matched from a local Foundry/Hardhat build artifact (ARTIFACT_DIRS): recompiled with the official solc build and matched against the on-chain runtime bytecode — no pasting needed',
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
  const conflicting = contractSource.conflictingImplementations ?? [];
  const hasConflicts = conflicting.length > 0;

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
      {hasConflicts && (
        <ProxyConflictWarning
          chainId={currentChainId}
          signals={conflicting}
          message="Conflicting implementations — on-chain proxy signals disagree about this contract's implementation. Do not trust a single source; the proxy may be malformed or spoofed."
          testId="contract-proxy-conflict-warning"
          className={cacheNoticeStyles}
        />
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
                {proxyTypeBadgeLabel(contractSource.proxyType)}
              </span>
            </InfoItem>
            {!hasConflicts &&
              (isDiamond ? (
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
              ))}
          </>
        )}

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
