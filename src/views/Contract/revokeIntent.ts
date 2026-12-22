import { parseAbi } from 'viem';

import { HEX_ADDRESS_RE } from '@/util/address';

export type RevokeKind = 'erc20' | 'erc721' | 'erc1155';

export type RevokeIntent = {
  kind: RevokeKind;
  token: string;
  spender: string;
  tokenId?: string;
};

const REVOKE_VERSION = '1';
const ADDRESS_PATTERN = HEX_ADDRESS_RE;
const TOKEN_ID_PATTERN = /^\d+$/;

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

const REVOKE_FRAGMENTS: Record<RevokeKind, string> = {
  erc20: JSON.stringify(
    parseAbi(['function approve(address spender, uint256 value) returns (bool)']),
  ),
  erc721: JSON.stringify(parseAbi(['function approve(address to, uint256 tokenId)'])),
  erc1155: JSON.stringify(
    parseAbi(['function setApprovalForAll(address operator, bool approved)']),
  ),
};

const validateIntent = (
  kind: string,
  token: string,
  spender: string,
  tokenId: string | undefined,
): RevokeIntent | null => {
  if (kind !== 'erc20' && kind !== 'erc721' && kind !== 'erc1155') return null;
  const normalizedToken = token.trim().toLowerCase();
  const normalizedSpender = spender.trim().toLowerCase();
  if (!ADDRESS_PATTERN.test(normalizedToken)) return null;
  if (!ADDRESS_PATTERN.test(normalizedSpender)) return null;
  if (kind === 'erc721') {
    if (tokenId === undefined || !TOKEN_ID_PATTERN.test(tokenId)) return null;
    return {
      kind,
      token: normalizedToken,
      spender: normalizedSpender,
      tokenId: String(BigInt(tokenId)),
    };
  }
  if (tokenId !== undefined) return null;
  return { kind, token: normalizedToken, spender: normalizedSpender };
};

export const encodeRevokeIntent = (intent: RevokeIntent): string | null => {
  const canonical = validateIntent(intent.kind, intent.token, intent.spender, intent.tokenId);
  if (canonical === null) return null;
  const parts = [REVOKE_VERSION, canonical.kind, canonical.token, canonical.spender];
  if (canonical.kind === 'erc721') parts.push(canonical.tokenId ?? '');
  return parts.join('.');
};

export const decodeRevokeIntent = (raw: string): RevokeIntent | null => {
  const parts = raw.split('.');
  if (parts.length !== 4 && parts.length !== 5) return null;
  const [version, kind, token, spender, tokenId] = parts;
  if (version !== REVOKE_VERSION) return null;
  if (kind === 'erc721') {
    if (tokenId === undefined) return null;
  } else if (tokenId !== undefined) {
    return null;
  }
  return validateIntent(kind, token, spender, tokenId);
};

type RevokeCall = {
  kind: RevokeKind;
  signature: string;
  functionName: string;
  args: readonly string[];
  fragmentAbi: string;
  summary: string;
};

export const buildRevokeCall = (intent: RevokeIntent): RevokeCall | null => {
  const canonical = validateIntent(intent.kind, intent.token, intent.spender, intent.tokenId);
  if (canonical === null) return null;
  switch (canonical.kind) {
    case 'erc20':
      return {
        kind: 'erc20',
        signature: 'approve(address,uint256)',
        functionName: 'approve',
        args: [canonical.spender, '0'],
        fragmentAbi: REVOKE_FRAGMENTS.erc20,
        summary:
          `approve(${canonical.spender}, 0) sets this spender's allowance to zero — ` +
          'the standard ERC-20 revoke.',
      };
    case 'erc721':
      return {
        kind: 'erc721',
        signature: 'approve(address,uint256)',
        functionName: 'approve',
        args: [ZERO_ADDRESS, canonical.tokenId ?? ''],
        fragmentAbi: REVOKE_FRAGMENTS.erc721,
        summary:
          `approve(${ZERO_ADDRESS}, ${canonical.tokenId}) clears the approval for ` +
          `token #${canonical.tokenId} only — other tokens and operator approvals ` +
          'keep their state.',
      };
    case 'erc1155':
      return {
        kind: 'erc1155',
        signature: 'setApprovalForAll(address,bool)',
        functionName: 'setApprovalForAll',
        args: [canonical.spender, 'false'],
        fragmentAbi: REVOKE_FRAGMENTS.erc1155,
        summary:
          `setApprovalForAll(${canonical.spender}, false) revokes this operator's ` +
          'access to every token id of this contract.',
      };
  }
};

type RevokeFunctionCandidate = {
  name: string;
  inputs: readonly { type: string }[];
  interactionType?: string;
};

type RevokeTargetSelection = {
  call: RevokeCall;
  source: 'verified-abi' | 'standard-fragment';
};

export const resolveRevokeTarget = (
  intent: RevokeIntent,
  verifiedFunctions: readonly RevokeFunctionCandidate[],
): RevokeTargetSelection | null => {
  const call = buildRevokeCall(intent);
  if (call === null) return null;
  const verifiedHasSignature = verifiedFunctions.some(func => {
    if (func.interactionType === 'read') return false;
    if (func.name !== call.functionName) return false;
    const signature = `${func.name}(${func.inputs.map(input => input.type).join(',')})`;
    return signature === call.signature;
  });
  return { call, source: verifiedHasSignature ? 'verified-abi' : 'standard-fragment' };
};
