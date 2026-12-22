import { encodeFunctionData, toEventSelector, type Abi, type Hex } from 'viem';
import { RECIPIENT, SENDER } from './fixtures';

const transferFunction = {
  type: 'function',
  name: 'transfer',
  inputs: [
    { name: 'to', type: 'address' },
    { name: 'amount', type: 'uint256' },
  ],
  outputs: [],
  stateMutability: 'nonpayable',
};
const transferEvent = {
  type: 'event',
  name: 'Transfer',
  inputs: [
    { name: 'from', type: 'address', indexed: true },
    { name: 'to', type: 'address', indexed: true },
    { name: 'value', type: 'uint256', indexed: false },
  ],
};

// The verified-source ABI the decode paths exercise: transfer + Transfer.
export const transferAbiJson = JSON.stringify([transferFunction, transferEvent]);
export const parsedTransferAbi = JSON.parse(transferAbiJson) as Abi;
export const parsedTransferFunctionAbi = JSON.parse(JSON.stringify([transferFunction])) as Abi;

export const AMOUNT = 1000000n;
export const inputData = encodeFunctionData({
  abi: parsedTransferAbi,
  functionName: 'transfer',
  args: [RECIPIENT, AMOUNT],
});
export const fnSelector = inputData.slice(0, 10);

// Canonical ERC-20 Transfer receipt log: indexed from/to in topics, the
// uint256 value as the single non-indexed data word.
export const transferTopic0 = toEventSelector('Transfer(address,address,uint256)');
export const addressTopic = (addr: string): Hex => `0x${addr.slice(2).toLowerCase().padStart(64, '0')}`;
export const makeTransferLog = (token: string) => ({
  address: token,
  topics: [transferTopic0, addressTopic(SENDER), addressTopic(RECIPIENT)],
  data: `0x${AMOUNT.toString(16).padStart(64, '0')}`,
  logIndex: '0',
});
