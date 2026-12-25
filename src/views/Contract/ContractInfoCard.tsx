import type { Dispatch, SetStateAction } from 'react';
import { css, cx } from '@linaria/core';
import { TypedLink } from '@native-router/react';
import { getChainName } from '@/config/chains';
import { t, useLocale } from '@/i18n';
import type { MessageKey } from '@/i18n/catalog/en';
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
import { proxyTypeDisplayLabel } from './resolveProxyImplementation';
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
  proxyTypeDisplayLabel(proxyType ?? undefined);

const sourcifyVerifyUrl = (chainId: number, address: string) =>
  `https://verify.sourcify.dev/widget?chainId=${chainId}&address=${address}`;

const formatCreationGas = (gasUsed: string): string => {
  try {
    const gas = BigInt(gasUsed);
    return gas > 0n ? `${formatBigInt(gas)} gas` : t('contract.info.unknown');
  } catch {
    return t('contract.info.unknown');
  }
};

const verificationStatusLabel = (status: string): string => {
  if (status === 'verified') return t('contract.verificationStatus.verified');
  if (status === 'partial') return t('contract.verificationStatus.partial');
  if (status === 'unverified') return t('contract.verificationStatus.unverified');
  return status;
};

const VERIFICATION_SOURCE_KEYS: Record<string, { labelKey: MessageKey; titleKey: MessageKey }> = {
  'sourcify': {
    labelKey: 'contract.source.sourcify.label',
    titleKey: 'contract.source.sourcify.title',
  },
  'blockscan': {
    labelKey: 'contract.source.blockscan.label',
    titleKey: 'contract.source.blockscan.title',
  },
  'manual': {
    labelKey: 'contract.source.manual.label',
    titleKey: 'contract.source.manual.title',
  },
  'local-compile': {
    labelKey: 'contract.source.localCompile.label',
    titleKey: 'contract.source.localCompile.title',
  },
  'artifact': {
    labelKey: 'contract.source.artifact.label',
    titleKey: 'contract.source.artifact.title',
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
  useLocale();
  const conflicting = contractSource.conflictingImplementations ?? [];
  const hasConflicts = conflicting.length > 0;

  return (
    <div className={cardStyles}>
      <div className={cardHeaderStyles}>
        <h2>{t('contract.info.title')}</h2>
        <Button
          variant="outline"
          size="sm"
          onClick={handleClearCache}
          disabled={refreshing}
        >
          {refreshing ? t('contract.info.refreshing') : t('contract.info.forceRefresh')}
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
          message={t('contract.info.conflict')}
          testId="contract-proxy-conflict-warning"
          className={cacheNoticeStyles}
        />
      )}
      <InfoGrid className={infoGridStyles}>
        {contractSource.name && (
          <InfoItem label={t('contract.field.contractName')}>{contractSource.name}</InfoItem>
        )}
        <InfoItem label={t('contract.field.verificationStatus')}>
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
            {verificationStatusLabel(contractSource.verificationStatus)}
          </span>
        </InfoItem>
        {contractSource.verificationStatus === 'unverified' && (
          <InfoItem label={t('contract.field.verifyThis')}>
            <span className={verifyCellStyles}>
              <a
                className={verifyLinkStyles}
                href={sourcifyVerifyUrl(currentChainId, address ?? '')}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('contract.info.verifiedAtSourcify')}
              </a>
              <button
                type="button"
                className={verifyInlineButtonStyles}
                aria-expanded={verifyPanelOpen}
                onClick={() => setVerifyPanelOpen(open => !open)}
              >
                {verifyPanelOpen
                  ? t('contract.info.hideVerification')
                  : t('contract.info.showVerification')}
              </button>
              <span className={verifyHintStyles}>{t('contract.info.verifiedHint')}</span>
            </span>
          </InfoItem>
        )}
        {contractSource.verificationSource === 'manual' && (
          <InfoItem label={t('contract.field.localTrustMark')}>
            <span className={verifyCellStyles}>
              <button
                type="button"
                className={verifyInlineButtonStyles}
                aria-expanded={verifyPanelOpen}
                onClick={() => setVerifyPanelOpen(open => !open)}
              >
                {verifyPanelOpen
                  ? t('contract.info.hideLocalTrust')
                  : t('contract.info.manageLocalTrust')}
              </button>
              <span className={verifyHintStyles}>{t('contract.info.localTrustHint')}</span>
            </span>
          </InfoItem>
        )}
        <InfoItem label={t('contract.field.verificationSource')}>
          {(() => {
            const meta = VERIFICATION_SOURCE_KEYS[contractSource.verificationSource];
            return meta ? (
              <span title={t(meta.titleKey)}>{t(meta.labelKey)}</span>
            ) : (
              contractSource.verificationSource
            );
          })()}
        </InfoItem>
        {contractSource.compilerVersion && (
          <InfoItem label={t('contract.field.compilerVersion')}>
            {contractSource.compilerVersion}
            {contractSource.evmVersion &&
              ` ${t('contract.info.evmVersion', { evm: contractSource.evmVersion })}`}
          </InfoItem>
        )}
        {contractSource.optimizationEnabled !== undefined && (
          <InfoItem label={t('contract.field.optimization')}>
            {contractSource.optimizationEnabled
              ? t('contract.info.enabled')
              : t('contract.info.disabled')}
            {contractSource.optimizationRuns &&
              ` ${t('contract.info.optimizationRuns', { runs: contractSource.optimizationRuns })}`}
          </InfoItem>
        )}
        {contractSource.isProxy && (
          <>
            <InfoItem label={t('contract.field.proxyType')}>
              <span className={cx(badgeOk, proxyTypeBadgeStyles)}>
                {proxyTypeBadgeLabel(contractSource.proxyType)}
              </span>
            </InfoItem>
            {!hasConflicts &&
              (isDiamond ? (
                <InfoItem label={t('contract.field.facets')}>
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
                  <InfoItem label={t('contract.field.implementation')}>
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
            <InfoItem label={t('contract.field.creationTransaction')}>
              <TypedLink
                className={linkStyle}
                to={`/chain/${currentChainId}/tx/${creationInfo.txHash}`}
              >
                {creationInfo.txHash}
              </TypedLink>
            </InfoItem>
            <InfoItem label={t('contract.field.creationBlock')}>
              <TypedLink
                className={linkStyle}
                to={`/chain/${currentChainId}/block/${creationInfo.blockNumber}`}
              >
                #{creationInfo.blockNumber}
              </TypedLink>
            </InfoItem>
            <InfoItem label={t('contract.field.creator')}>
              <TypedLink
                className={linkStyle}
                to={`/chain/${currentChainId}/address/${creationInfo.creator}`}
              >
                {creationInfo.creator}
              </TypedLink>
            </InfoItem>
            <InfoItem label={t('contract.field.creationTime')}>
              {formatDateTime(creationInfo.timestamp * 1000)}
            </InfoItem>
            <InfoItem label={t('contract.field.gasUsed')}>
              {(() => {
                const gasLabel = formatCreationGas(creationInfo.gasUsed);
                return (
                  <span
                    title={
                      gasLabel === t('contract.info.unknown')
                        ? t('contract.info.gasNotRecorded')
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
          <InfoItem label={t('contract.field.creationInfo')}>{t('common.loading')}</InfoItem>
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
