export type AbiFunction = {
  type: 'function';
  name: string;
  inputs: Array<{ type: string; name?: string }>;
  outputs: Array<{ type: string; name?: string }>;
  stateMutability?: 'pure' | 'view' | 'nonpayable' | 'payable';
};

export type AbiEvent = {
  type: 'event';
  name: string;
  inputs: Array<{ type: string; name?: string; indexed?: boolean }>;
};

export type AbiError = {
  type: 'error';
  name: string;
  inputs: Array<{ type: string; name?: string }>;
};

// Generate function signatures
export function generateFunctionSignature(func: AbiFunction): string {
  const inputs = func.inputs?.map(input => input.type).join(', ') ?? '';
  return `${func.name}(${inputs})`;
}

// Generate event signatures
export function generateEventSignature(event: AbiEvent): string {
  const inputs = event.inputs?.map(input => input.type).join(', ') ?? '';
  return `${event.name}(${inputs})`;
}
