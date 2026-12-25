import type { Dispatch, SetStateAction } from 'react';
import { SourceCodeViewer } from '@/components/SourceCodeViewer';
import { t, useLocale } from '@/i18n';
import { EventsPanel } from './EventsPanel';
import { AbiListPanel } from './AbiListPanel';
import { parseAbiEntries } from './abiList';
import { ContractInteract } from './ContractInteract';
import { StoragePanel } from './StoragePanel';
import { OpenInIdeButton } from './OpenInIdeButton';
import { cardStyles, cardHeaderStyles } from './styles';
import type { ContractABI, ContractCreationInfo, ContractSource } from './types';
import { AbiUnlockHint } from './ContractPageStates';
import type { TabId } from './useContractRouteState';
import type { RevokeIntent } from './revokeIntent';

type ContractTabPanelsProps = {
  activeTab: TabId;
  contractSource: ContractSource;
  contractTarget: 'proxy' | 'impl';
  setContractTarget: Dispatch<SetStateAction<'proxy' | 'impl'>>;
  isProxy: boolean | undefined;
  customAbiRaw: string | null;
  customAbiActive: boolean;
  effectiveABI: ContractABI | null;
  serverAbiUnavailable: boolean;
  abiLocked: boolean;
  implNotVerifiedTier: boolean | undefined;
  abiHasEvents: boolean;
  creationInfo: ContractCreationInfo | null;
  currentChainId: number;
  address: string;
  svParam: string | undefined;
  handleStoragePathChange: (sv: string | undefined) => void;
  setAbiFocusSignal: Dispatch<SetStateAction<number>>;
  revokeIntent: RevokeIntent | null;
};

export function ContractTabPanels({
  activeTab,
  contractSource,
  contractTarget,
  setContractTarget,
  isProxy,
  customAbiRaw,
  customAbiActive,
  effectiveABI,
  serverAbiUnavailable,
  abiLocked,
  implNotVerifiedTier,
  abiHasEvents,
  creationInfo,
  currentChainId,
  address,
  svParam,
  handleStoragePathChange,
  setAbiFocusSignal,
  revokeIntent,
}: ContractTabPanelsProps) {
  useLocale();
  const abiUnlockHint = () => (
    <AbiUnlockHint
      title={t('contract.tab.pasteAbiToUnlock')}
      message={
        implNotVerifiedTier
          ? t('contract.tab.implUnverifiedAbi')
          : t('contract.tab.noAbiAvailable')
      }
      onFocusPanel={() => setAbiFocusSignal(n => n + 1)}
      onSwitchView={implNotVerifiedTier ? () => setContractTarget('proxy') : undefined}
    />
  );

  return (
    <>
      {activeTab === 'source' && (
        <div className={cardStyles}>
          <div className={cardHeaderStyles}>
            <h2>
              {isProxy
                ? contractTarget === 'impl'
                  ? t('contract.tab.implSource', {
                      name: contractSource.implementationContract?.name ?? t('contract.info.unknown'),
                    })
                  : t('contract.tab.proxySource')
                : t('contract.tab.sourceCode')}
            </h2>
            <OpenInIdeButton chainId={currentChainId} address={address} />
          </div>
          {contractTarget === 'impl' && contractSource.implementationContract?.sourceCode ? (
            <SourceCodeViewer
              sourceCode={contractSource.implementationContract.sourceCode}
              sourceFiles={contractSource.implementationContract.sourceFiles}
            />
          ) : contractSource.sourceCode ? (
            <SourceCodeViewer
              sourceCode={contractSource.sourceCode}
              sourceFiles={contractSource.sourceFiles}
            />
          ) : (
            <div>{t('contract.tab.noSourceCode')}</div>
          )}
        </div>
      )}

      {activeTab === 'abi' &&
        (abiLocked ? (
          abiUnlockHint()
        ) : (
          <div className={cardStyles}>
            <h2>
              {isProxy
                ? contractTarget === 'impl'
                  ? t('contract.tab.implAbi', {
                      name: contractSource.implementationContract?.name ?? t('contract.info.unknown'),
                    })
                  : t('contract.tab.proxyAbi')
                : t('contract.tab.contractAbi')}
            </h2>
            {customAbiActive ? (
              <AbiListPanel
                abi={parseAbiEntries(customAbiRaw ?? '')}
                rawJson={customAbiRaw ?? ''}
                provenanceLabel={t('contract.tab.customAbiProvenance')}
              />
            ) : contractTarget === 'impl' && contractSource.implementationContract?.abi ? (
              <AbiListPanel
                abi={parseAbiEntries(contractSource.implementationContract.abi)}
                rawJson={JSON.stringify(
                  JSON.parse(contractSource.implementationContract.abi),
                  null,
                  2,
                )}
              />
            ) : contractSource.abi ? (
              <AbiListPanel
                abi={parseAbiEntries(contractSource.abi)}
                rawJson={JSON.stringify(JSON.parse(contractSource.abi), null, 2)}
              />
            ) : (
              <SourceCodeViewer sourceCode={t('contract.tab.noAbiScreen')} />
            )}
          </div>
        ))}

      {activeTab === 'events' && (
        <>
          {!abiHasEvents && (
            <AbiUnlockHint
              title={t('contract.tab.pasteEventsAbi')}
              message={
                abiLocked
                  ? implNotVerifiedTier
                    ? t('contract.tab.implUnverifiedEvents')
                    : t('contract.tab.noAbiEvents')
                  : t('contract.tab.noEventDefinitions')
              }
              onFocusPanel={
                serverAbiUnavailable ? () => setAbiFocusSignal(n => n + 1) : undefined
              }
              onSwitchView={
                abiLocked && implNotVerifiedTier
                  ? () => setContractTarget('proxy')
                  : undefined
              }
            />
          )}
          <EventsPanel
            chainId={currentChainId}
            contractAddress={address as `0x${string}`}
            abiEvents={effectiveABI?.events ?? []}
            creationBlock={creationInfo?.blockNumber}
            abi={effectiveABI?.abi ? JSON.parse(effectiveABI.abi) : undefined}
          />
        </>
      )}

      {activeTab === 'storage' && (
        <StoragePanel
          chainId={currentChainId}
          address={address as `0x${string}`}
          contractSource={contractSource}
          contractTarget={contractTarget}
          initialStoragePath={svParam}
          onStoragePathChange={handleStoragePathChange}
        />
      )}

      {activeTab === 'interact' && (
        <ContractInteract
          chainId={currentChainId}
          contractAddress={address}
          contractSource={contractSource}
          contractTarget={isProxy ? contractTarget : undefined}
          abiOverride={serverAbiUnavailable && customAbiRaw ? customAbiRaw : undefined}
          revoke={revokeIntent}
        />
      )}
    </>
  );
}
