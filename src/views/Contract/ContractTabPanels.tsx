import type { Dispatch, SetStateAction } from 'react';
import { SourceCodeViewer } from '@/components/SourceCodeViewer';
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

// The five tab panels under the tab bar (Source / ABI / Events / Storage /
// Interact), gated on the active tab.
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
  return (
    <>
      {/* Source Code */}
      {activeTab === 'source' && (
        <div className={cardStyles}>
          <div className={cardHeaderStyles}>
            <h2>
              {isProxy
                ? contractTarget === 'impl'
                  ? `Implementation Source (${contractSource.implementationContract?.name ?? 'Unknown'})`
                  : 'Proxy Contract Source'
                : 'Source Code'}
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
            <div>No source code available</div>
          )}
        </div>
      )}

      {/* ABI */}
      {activeTab === 'abi' &&
        (abiLocked ? (
          <AbiUnlockHint
            title="Paste an ABI to unlock this tab"
            message={
              implNotVerifiedTier
                ? 'Implementation not verified — paste its ABI, or switch to the Proxy view to use the proxy\'s own ABI.'
                : 'No ABI is available for this contract. Use the custom ABI panel below the tab bar to paste one.'
            }
            onFocusPanel={() => setAbiFocusSignal(n => n + 1)}
            onSwitchView={implNotVerifiedTier ? () => setContractTarget('proxy') : undefined}
          />
        ) : (
          <div className={cardStyles}>
            <h2>
              {isProxy
                ? contractTarget === 'impl'
                  ? `Implementation ABI (${contractSource.implementationContract?.name ?? 'Unknown'})`
                  : 'Proxy Contract ABI'
                : 'Contract ABI'}
            </h2>
            {customAbiActive ? (
              // B3: while the pasted ABI drives the tabs, the server
              // answer is '[]' for unverified contracts — render the
              // paste itself with its provenance annotation instead
              // of an empty array that reads as a broken surface.
              <AbiListPanel
                abi={parseAbiEntries(customAbiRaw ?? '')}
                rawJson={customAbiRaw ?? ''}
                provenanceLabel="Custom ABI (this browser)"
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
              <SourceCodeViewer sourceCode="No ABI available" />
            )}
          </div>
        ))}

      {activeTab === 'events' && (
        <>
          {/* Without ABI event definitions the table below shows raw
              (undecoded) rows; the pointer explains what unlocks
              decoding + filtering. Indexed ranges and statistics stay
              reachable either way. */}
          {!abiHasEvents && (
            <AbiUnlockHint
              title="Paste an ABI with event definitions"
              message={
                abiLocked
                  ? implNotVerifiedTier
                    ? 'Implementation not verified — paste its ABI with event definitions, or switch to the Proxy view to use the proxy\'s own ABI.'
                    : 'No ABI is available for this contract. Use the custom ABI panel below the tab bar to paste an ABI with event definitions to decode and filter events.'
                  : 'The current ABI has no event definitions. Paste an ABI with event definitions to decode and filter events.'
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

      {activeTab === 'interact' &&
        // A revoke intent unlocks the tab even without a verified
        // ABI: its standard-ABI fragment keeps the revoke call
        // callable (ContractInteract renders the honest
        // ABI-unavailable note for everything else).
        (abiLocked && revokeIntent === null ? (
          <AbiUnlockHint
            title="Paste an ABI to unlock this tab"
            message={
              implNotVerifiedTier
                ? 'Implementation not verified — paste its ABI, or switch to the Proxy view to use the proxy\'s own ABI.'
                : 'No ABI is available for this contract. Use the custom ABI panel below the tab bar to paste one.'
            }
            onFocusPanel={() => setAbiFocusSignal(n => n + 1)}
            onSwitchView={implNotVerifiedTier ? () => setContractTarget('proxy') : undefined}
          />
        ) : (
          <ContractInteract
            chainId={currentChainId}
            contractAddress={address}
            contractSource={contractSource}
            contractTarget={isProxy ? contractTarget : undefined}
            abiOverride={serverAbiUnavailable && customAbiRaw ? customAbiRaw : undefined}
            revoke={revokeIntent}
          />
        ))}
    </>
  );
}
