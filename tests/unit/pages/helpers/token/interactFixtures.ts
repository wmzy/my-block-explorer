import type { ContractSource } from '@/views/Contract/types';

export const CONTRACT = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

export const TX_HASH = '0xabcd00000000000000000000000000000000000000000000000000000000beef';

// Standalone read surface: a no-arg view function submits without any
// argument inputs, so tests exercise exactly the block-override path.
export const READ_ABI = JSON.stringify([
  {
    type: 'function',
    name: 'owner',
    inputs: [],
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
  },
]);

// Standalone write surface: a no-arg nonpayable function.
export const WRITE_ABI = JSON.stringify([
  {
    type: 'function',
    name: 'pause',
    inputs: [],
    outputs: [],
    stateMutability: 'nonpayable',
  },
]);

// A plain token surface: transfer(address,uint256) → bool.
export const TRANSFER_ABI = JSON.stringify([
  {
    type: 'function',
    name: 'transfer',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'nonpayable',
  },
]);

export const verifiedSource = (
  abi: string,
  address: string,
  name: string,
): ContractSource => ({
  chainId: 1,
  address,
  name,
  sourceCode: '',
  abi,
  verificationStatus: 'verified',
  verificationSource: 'sourcify',
  lastChecked: '2026-01-01T00:00:00Z',
});
