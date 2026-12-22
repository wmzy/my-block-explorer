import { SourcifyVerifyPanel } from './SourcifyVerifyPanel';
import { CompileVerifyPanel } from './CompileVerifyPanel';
import { ManualVerifyPanel } from './ManualVerifyPanel';
import type { ContractSource } from './types';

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
      {contractSource.verificationStatus === 'unverified' && verifyPanelOpen && (
        <SourcifyVerifyPanel
          chainId={currentChainId}
          address={address}
          onVerified={() => void refetchSource()}
        />
      )}

      {(contractSource.verificationStatus === 'unverified' ||
        contractSource.verificationSource === 'manual') &&
        verifyPanelOpen && (
        <CompileVerifyPanel
          chainId={currentChainId}
          address={address ?? ''}
          onVerified={() => void refetchSource()}
        />
      )}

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
