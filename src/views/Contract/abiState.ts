import { parseAbiString } from './CustomAbiPanel';
import type { ContractABI, ContractSource } from './types';

const parseABI = (contract: ContractSource | null): ContractABI | null =>
  contract?.abi ? parseAbiString(contract.abi, contract.verificationStatus) : null;

export const deriveAbiState = ({
  contractSource,
  isProxy,
  contractTarget,
  customAbiRaw,
}: {
  contractSource: ContractSource | undefined;
  isProxy: boolean | undefined;
  contractTarget: 'proxy' | 'impl';
  customAbiRaw: string | null;
}) => {
  const proxyABI = parseABI(contractSource ?? null);
  const implABI = parseABI(contractSource?.implementationContract ?? null);
  const abiHasNoEntries = (abi: ContractABI | null): boolean =>
    !abi || (abi.functions.length === 0 && abi.events.length === 0 && abi.errors.length === 0);
  const serverAbi = isProxy ? (contractTarget === 'impl' ? implABI : proxyABI) : proxyABI;
  const serverAbiUnavailable = abiHasNoEntries(serverAbi);
  const implNotVerifiedTier =
    isProxy && contractTarget === 'impl' && abiHasNoEntries(implABI) && !abiHasNoEntries(proxyABI);
  const effectiveABI = serverAbiUnavailable
    ? customAbiRaw
      ? parseAbiString(customAbiRaw, contractSource?.verificationStatus ?? 'unverified')
      : null
    : serverAbi;
  const customAbiActive = serverAbiUnavailable && !!effectiveABI;
  const customAbiShadowed = !!customAbiRaw?.trim() && !serverAbiUnavailable;
  const abiLocked = serverAbiUnavailable && !effectiveABI;
  const abiHasEvents = !!effectiveABI && effectiveABI.events.length > 0;
  const implViewLocked = abiHasNoEntries(implABI) && !customAbiRaw;

  return {
    serverAbiUnavailable,
    implNotVerifiedTier,
    effectiveABI,
    customAbiActive,
    customAbiShadowed,
    abiLocked,
    abiHasEvents,
    implViewLocked,
  };
};
