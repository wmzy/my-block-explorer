import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, createRoutes } from '@native-router/react';
import type { ComponentProps } from 'react';
import { FunctionCallForm } from '@/views/Contract/FunctionCallForm';

type FormProps = ComponentProps<typeof FunctionCallForm>;

export type CallFormOptions = {
  chainId?: number;
  contractAddress?: string;
  walletProvider?: FormProps['walletProvider'];
  abi?: FormProps['abi'];
  initialArgs?: FormProps['initialArgs'];
  defaultExpanded?: boolean;
};

// The prop shape every form suite renders with: empty result/error/loading
// stores and the blank block override.
export const callFormProps = (
  func: FormProps['func'],
  onCall: FormProps['onCall'],
  options: CallFormOptions = {},
): FormProps => ({
  func,
  onCall,
  results: {},
  errors: {},
  loadingStates: {},
  chainId: options.chainId ?? 1,
  blockNumber: '',
  contractAddress: options.contractAddress,
  walletProvider: options.walletProvider,
  abi: options.abi,
  initialArgs: options.initialArgs,
  defaultExpanded: options.defaultExpanded,
});

// Function forms render collapsed; expand like a real user would (unless the
// form starts expanded).
const expandForm = (func: FormProps['func']) => {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(func.name) }));
};

export const renderCallForm = (
  func: FormProps['func'],
  onCall: FormProps['onCall'],
  options: CallFormOptions = {},
) => {
  const result = render(<FunctionCallForm {...callFormProps(func, onCall, options)} />);
  if (!options.defaultExpanded) expandForm(func);
  return result;
};

const NullView = () => null;

// The tx-hash success link renders a TypedLink, so the form mounts inside a
// MemoryRouter (callTraceCard test pattern); the form itself has no other
// routing dependency.
export const renderRoutedCallForm = (
  initialEntry: string,
  func: FormProps['func'],
  onCall: FormProps['onCall'],
  options: CallFormOptions = {},
) => {
  const result = render(
    <MemoryRouter
      routes={createRoutes([{ path: '/chain/:chainId/tx/:txHash', component: () => NullView }])}
      initialEntries={[initialEntry]}
    >
      <FunctionCallForm {...callFormProps(func, onCall, options)} />
    </MemoryRouter>,
  );
  if (!options.defaultExpanded) expandForm(func);
  return result;
};
