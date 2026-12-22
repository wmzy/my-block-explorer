import { render, screen, fireEvent } from '@testing-library/react';
import { ContractInteract } from '@/views/Contract/ContractInteract';
import type { ContractSource } from '@/views/Contract/types';

export type InteractProps = Partial<Parameters<typeof ContractInteract>[0]>;

// Function forms start collapsed inside a Collapsible (their content is
// aria-hidden, so the submit button is inaccessible to role queries): expand
// the header first, like a real user would.
export const expandFunction = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
};

export const renderInteractAt = (
  address: string,
  contractSource: ContractSource | null,
  props: InteractProps = {},
) =>
  render(
    <ContractInteract
      chainId={1}
      contractAddress={address}
      contractSource={contractSource}
      {...props}
    />,
  );
