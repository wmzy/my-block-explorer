import { SourcifyVerifyPanel } from './SourcifyVerifyPanel';
import { CompileVerifyPanel } from './CompileVerifyPanel';
import { ManualVerifyPanel } from './ManualVerifyPanel';
import type { ContractSource } from './types';

// In-page verification panels (Sourcify / compile / manual) for unverified or
// locally-marked contracts; opened from the info card.
type ContractVerificationPanelsProps = {
  contractSource: ContractSource;
  currentChainId: number;
  address: string;
  verifyPanelOpen: boolean;
  refetchSource: () => void;
};

export function ContractVerificationPanels({
  contractSource,
  currentChainId,
  address,
  verifyPanelOpen,
  refetchSource,
}: ContractVerificationPanelsProps) {
  return (
    <>
      {/* In-page Sourcify verification: opened from the unverified
          cell in the info grid above. Submits the picked bundle
          through the explorer backend; on success the source refetch
          flips this page to its verified state (unmounting the
          panel), while the banner inside it confirms the outcome in
          the meantime. The external widget deep link in the info
          grid stays as the alternative path. */}
      {contractSource.verificationStatus === 'unverified' && verifyPanelOpen && (
        <SourcifyVerifyPanel
          chainId={currentChainId}
          address={address}
          onVerified={() => void refetchSource()}
        />
      )}

      {/* Local compile verification: beside the Sourcify panel for
          unverified contracts, and also when only a manual trust
          mark exists (a recompile match is a real verification and
          upgrades the annotation). On success the source refetch
          flips this page to its verified state. */}
      {(contractSource.verificationStatus === 'unverified' ||
        contractSource.verificationSource === 'manual') &&
        verifyPanelOpen && (
        <CompileVerifyPanel
          chainId={currentChainId}
          address={address ?? ''}
          onVerified={() => void refetchSource()}
        />
      )}

      {/* Manual (local-trust) mark: offered alongside Sourcify for
          unverified contracts (the fallback for chains/deployments
          Sourcify cannot cover) and as the management surface when a
          mark already exists (state display + removal). Saves and
          removals refetch the source so the page reflects the new
          provenance immediately. */}
      {(contractSource.verificationStatus === 'unverified' ||
        contractSource.verificationSource === 'manual') &&
        verifyPanelOpen && (
        <ManualVerifyPanel
          chainId={currentChainId}
          address={address ?? ''}
          marked={contractSource.verificationSource === 'manual'}
          onChanged={() => void refetchSource()}
        />
      )}
    </>
  );
}
