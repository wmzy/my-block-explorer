import { parseAbiString } from './CustomAbiPanel';
import type { ContractABI, ContractSource } from './types';

// Thin adapter: server ABI strings live on the contract source payload
// (implementation or proxy side) and inherit its verification status.
const parseABI = (contract: ContractSource | null): ContractABI | null =>
  contract?.abi ? parseAbiString(contract.abi, contract.verificationStatus) : null;

// ABI resolution for the page: which side of a proxy each surface reads
// (implementation by default, the proxy side only while the user toggles
// it), the server/custom precedence, and the lock flags the tab panels
// key off.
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
  // The server-side ABI counts as available only when it carries at least
  // one usable entry — unverified contracts answer with an empty ABI.
  const abiHasNoEntries = (abi: ContractABI | null): boolean =>
    !abi || (abi.functions.length === 0 && abi.events.length === 0 && abi.errors.length === 0);
  const serverAbi = isProxy ? (contractTarget === 'impl' ? implABI : proxyABI) : proxyABI;
  const serverAbiUnavailable = abiHasNoEntries(serverAbi);
  // B2 proxy unlock tier: an unverified implementation locks the
  // Implementation view while the proxy itself still carries a usable
  // server ABI (verified, or the backend's synthesized implementation()
  // stub). That state must not read as "no ABI anywhere" — the unlock
  // hints name the implementation and offer the Proxy view instead.
  // The mirror tier (locked proxy view with a usable impl ABI) cannot
  // occur: every detected proxy answers with at least its own stub ABI.
  const implNotVerifiedTier =
    isProxy && contractTarget === 'impl' && abiHasNoEntries(implABI) && !abiHasNoEntries(proxyABI);
  // Without a server ABI the locally pasted one takes over, keeping the
  // ABI, Events and Interact views usable for unverified contracts.
  const effectiveABI = serverAbiUnavailable
    ? customAbiRaw
      ? parseAbiString(customAbiRaw, contractSource?.verificationStatus ?? 'unverified')
      : null
    : serverAbi;
  const customAbiActive = serverAbiUnavailable && !!effectiveABI;
  // A stored custom ABI that a server ABI now shadows (verification
  // succeeded after the paste): the paste is silently unused and would
  // linger in localStorage forever — the notice below makes that state
  // explicit instead of the badge quietly disappearing.
  const customAbiShadowed = !!customAbiRaw?.trim() && !serverAbiUnavailable;
  // ABI-dependent tabs with nothing to show: no server ABI and no pasted
  // ABI applied. The tab shell keeps the tabs clickable; the panels below
  // render the unlock pointer instead of their bare empty states.
  const abiLocked = serverAbiUnavailable && !effectiveABI;
  // The Events tab is always rendered (indexed ranges are queryable
  // without an ABI); the count badge and decoded table need ABI events.
  const abiHasEvents = !!effectiveABI && effectiveABI.events.length > 0;
  // Proxies default to the Interact tab once their layout is known —
  // unless the Implementation view would land locked (unverified
  // implementation, nothing pasted).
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
