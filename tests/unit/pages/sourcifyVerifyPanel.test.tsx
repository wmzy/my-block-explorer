import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import './helpers/topNavigationMock';
import './helpers/token/verifyPanelMocks';
import {
  VERIFY_ADDRESS as ADDRESS,
  mockHookResult,
  renderContractView,
  resetVerifyPanelState,
  unverifiedSourceResponse,
} from './helpers/token/verifyPanelHarness';

import { SourcifyVerifyPanel } from '@/views/Contract/SourcifyVerifyPanel';
import { post } from '@/util/http';
import { ApiError } from '@/util/apiError';
import { useContractSource } from '@/services/contracts';

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

const verifiedSourceResponse = {
  contractSource: {
    ...unverifiedSourceResponse.contractSource,
    name: 'TestToken',
    verificationStatus: 'verified',
    verificationSource: 'sourcify',
  },
};

const metadataFile = () =>
  new File([JSON.stringify({ compiler: { version: '0.8.20' } })], 'metadata.json', {
    type: 'application/json',
  });
const sourceFile = () =>
  new File(['pragma solidity ^0.8.20;\ncontract Storage {}\n'], 'contracts/Storage.sol');

beforeEach(() => {
  resetVerifyPanelState();
});

describe('Contract view - verify affordance', () => {
  it('offers the in-page panel in the unverified branch and opens it', async () => {
    const user = userEvent.setup();
    renderContractView(`/chain/1/contract/${ADDRESS}`);

    const toggle = await screen.findByRole('button', { name: 'Verify in this page' });
    await user.click(toggle);

    expect(await screen.findByRole('button', { name: 'Verify via Sourcify' })).toBeVisible();
    expect(screen.getByLabelText('Verification files')).toBeInTheDocument();
  });

  it('renders no verify affordance for a verified contract', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(verifiedSourceResponse));
    renderContractView(`/chain/1/contract/${ADDRESS}`);

    await screen.findByText('TestToken');
    expect(screen.queryByRole('button', { name: 'Verify in this page' })).not.toBeInTheDocument();
  });
});

describe('SourcifyVerifyPanel', () => {
  const renderPanel = () =>
    render(<SourcifyVerifyPanel chainId={1} address={ADDRESS} onVerified={vi.fn()} />);

  const upload = async (user: ReturnType<typeof userEvent.setup>, files: File[]) => {
    const input = screen.getByLabelText('Verification files');
    await user.upload(input, files);
  };

  it('disables submit until metadata.json is among the picked files', async () => {
    const user = userEvent.setup();
    renderPanel();

    expect(screen.getByRole('button', { name: 'Verify via Sourcify' })).toBeDisabled();

    await upload(user, [sourceFile()]);

    expect(screen.getByRole('button', { name: 'Verify via Sourcify' })).toBeDisabled();
    expect(screen.getByText(/metadata\.json is required/)).toBeInTheDocument();
    expect(screen.getAllByTestId('verify-file-chip')).toHaveLength(1);
    expect(post).not.toHaveBeenCalled();
  });

  it('enables submit once metadata.json and sources are picked, and removes chips', async () => {
    const user = userEvent.setup();
    renderPanel();

    await upload(user, [metadataFile(), sourceFile()]);

    expect(screen.getByRole('button', { name: 'Verify via Sourcify' })).toBeEnabled();
    expect(screen.getByText('metadata.json')).toBeInTheDocument();
    expect(screen.getByText(/contracts\/Storage\.sol/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove metadata.json' }));

    expect(screen.getByRole('button', { name: 'Verify via Sourcify' })).toBeDisabled();
    expect(screen.getByText(/metadata\.json is required/)).toBeInTheDocument();
  });

  it('refuses oversized bundles client-side', async () => {
    const user = userEvent.setup();
    renderPanel();

    await upload(user, [metadataFile(), new File(['x'.repeat(2 * 1024 * 1024 + 1)], 'big.sol')]);

    expect(screen.getByRole('button', { name: 'Verify via Sourcify' })).toBeDisabled();
    expect(screen.getByText(/the limit is 2 MB/)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('submits the bundle and shows the success banner plus refetch on verified', async () => {
    const onVerified = vi.fn();
    const user = userEvent.setup();
    vi.mocked(post).mockResolvedValue({ verified: true, status: 'perfect' });
    render(<SourcifyVerifyPanel chainId={1} address={ADDRESS} onVerified={onVerified} />);

    await upload(user, [metadataFile(), sourceFile()]);
    await user.click(screen.getByRole('button', { name: 'Verify via Sourcify' }));

    expect(await screen.findByText('Verified (perfect) — source refreshed')).toBeInTheDocument();
    expect(onVerified).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(`/api/chains/1/contracts/${ADDRESS}/verify`, {
      files: {
        'metadata.json': JSON.stringify({ compiler: { version: '0.8.20' } }),
        'contracts/Storage.sol': 'pragma solidity ^0.8.20;\ncontract Storage {}\n',
      },
    });
  });

  it('renders a sourcify refusal verbatim', async () => {
    const user = userEvent.setup();
    vi.mocked(post).mockResolvedValue({
      verified: false,
      kind: 'rejected',
      message: 'The onchain and recompiled bytecodes don\'t match.',
    });
    renderPanel();

    await upload(user, [metadataFile(), sourceFile()]);
    await user.click(screen.getByRole('button', { name: 'Verify via Sourcify' }));

    expect(
      await screen.findByText('The onchain and recompiled bytecodes don\'t match.'),
    ).toBeInTheDocument();
  });

  it('names the chain-unsupported outcome in plain words', async () => {
    const user = userEvent.setup();
    vi.mocked(post).mockResolvedValue({
      verified: false,
      kind: 'unsupported_chain',
      message: 'The chain with chainId 9429413 is not supported',
    });
    renderPanel();

    await upload(user, [metadataFile(), sourceFile()]);
    await user.click(screen.getByRole('button', { name: 'Verify via Sourcify' }));

    expect(
      await screen.findByText(
        'Sourcify does not support this chain: The chain with chainId 9429413 is not supported',
      ),
    ).toBeInTheDocument();
  });

  it('shows the admin-token hint on 403', async () => {
    const user = userEvent.setup();
    vi.mocked(post).mockRejectedValue(new ApiError('Forbidden', 403));
    renderPanel();

    await upload(user, [metadataFile(), sourceFile()]);
    await user.click(screen.getByRole('button', { name: 'Verify via Sourcify' }));

    expect(
      await screen.findByText(/Requires admin token — set it via ⚙️ RPC → Admin token/),
    ).toBeInTheDocument();
  });

  it('attributes a 502 to the sourcify round trip and invites a retry', async () => {
    const user = userEvent.setup();
    vi.mocked(post).mockRejectedValue(new ApiError('Sourcify server error (HTTP 502).', 502));
    renderPanel();

    await upload(user, [metadataFile(), sourceFile()]);
    await user.click(screen.getByRole('button', { name: 'Verify via Sourcify' }));

    expect(
      await screen.findByText(/Sourcify server error \(HTTP 502\)\. Try again in a moment\./),
    ).toBeInTheDocument();
  });

  it('attributes a connection failure to the explorer API', async () => {
    const user = userEvent.setup();
    vi.mocked(post).mockRejectedValue(new ApiError('backend unconnected', 0));
    renderPanel();

    await upload(user, [metadataFile(), sourceFile()]);
    await user.click(screen.getByRole('button', { name: 'Verify via Sourcify' }));

    expect(await screen.findByText(/explorer API is unreachable/)).toBeInTheDocument();
  });

  it('re-enables submit after a failed submission', async () => {
    const user = userEvent.setup();
    vi.mocked(post).mockRejectedValueOnce(new ApiError('nope', 500));
    renderPanel();

    await upload(user, [metadataFile(), sourceFile()]);
    await user.click(screen.getByRole('button', { name: 'Verify via Sourcify' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Verify via Sourcify' })).toBeEnabled(),
    );
  });
});
