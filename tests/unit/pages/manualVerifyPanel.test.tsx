import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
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

import { ManualVerifyPanel } from '@/views/Contract/ManualVerifyPanel';
import { post, del } from '@/util/http';
import { ApiError } from '@/util/apiError';
import { useContractSource } from '@/services/contracts';

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

const VALID_ABI = '[{"type":"function","name":"get","inputs":[],"outputs":[]}]';

const manualSourceResponse = {
  contractSource: {
    ...unverifiedSourceResponse.contractSource,
    verificationStatus: 'verified',
    verificationSource: 'manual',
  },
};

beforeEach(() => {
  resetVerifyPanelState();
});

describe('Contract view - manual trust affordance', () => {
  it('offers the manual panel alongside Sourcify in the unverified branch', async () => {
    const user = userEvent.setup();
    renderContractView(`/chain/1/contract/${ADDRESS}`);

    await user.click(await screen.findByRole('button', { name: 'Verify in this page' }));

    expect(await screen.findByRole('button', { name: 'Verify via Sourcify' })).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Mark as trusted locally' })).toBeVisible();
  });

  it('shows the Manual (local trust) badge and manage cell for a manual mark', async () => {
    vi.mocked(useContractSource).mockReturnValue(mockHookResult(manualSourceResponse));
    renderContractView(`/chain/1/contract/${ADDRESS}`);

    expect(await screen.findByText('Manual (local trust)')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Verify in this page' })).not.toBeInTheDocument();

    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Manage local trust mark' }));

    expect(await screen.findByRole('button', { name: 'Remove local trust mark' })).toBeVisible();
    expect(screen.getByText(/not cryptographic verification/)).toBeInTheDocument();
  });
});

describe('ManualVerifyPanel', () => {
  const renderPanel = (marked = false) =>
    render(<ManualVerifyPanel chainId={1} address={ADDRESS} marked={marked} onChanged={vi.fn()} />);

  const pasteAbi = (raw: string) => {
    fireEvent.change(screen.getByLabelText('ABI (JSON array, required)'), {
      target: { value: raw },
    });
  };

  it('states the local-trust copy, not cryptographic verification', () => {
    renderPanel();

    expect(screen.getByText(/not cryptographic verification/i)).toBeInTheDocument();
    expect(screen.getByText(/not shared anywhere unless your server is/i)).toBeInTheDocument();
  });

  it('disables submit until the ABI parses as a non-empty array', async () => {
    renderPanel();

    expect(screen.getByRole('button', { name: 'Mark as trusted locally' })).toBeDisabled();

    pasteAbi('not json');
    expect(screen.getByRole('button', { name: 'Mark as trusted locally' })).toBeDisabled();
    expect(screen.getByText(/Not valid JSON/)).toBeInTheDocument();

    pasteAbi('{"type":"function"}');
    expect(screen.getByRole('button', { name: 'Mark as trusted locally' })).toBeDisabled();
    expect(screen.getByText(/must be a JSON array/)).toBeInTheDocument();

    pasteAbi('[]');
    expect(screen.getByRole('button', { name: 'Mark as trusted locally' })).toBeDisabled();
    expect(screen.getByText(/at least one entry/)).toBeInTheDocument();

    pasteAbi(VALID_ABI);
    expect(screen.getByRole('button', { name: 'Mark as trusted locally' })).toBeEnabled();
    expect(post).not.toHaveBeenCalled();
  });

  it('submits the pasted payload and shows the success banner plus refetch', async () => {
    const onChanged = vi.fn();
    const user = userEvent.setup();
    vi.mocked(post).mockResolvedValue({ verified: true, verificationSource: 'manual' });
    render(
      <ManualVerifyPanel chainId={1} address={ADDRESS} marked={false} onChanged={onChanged} />,
    );

    pasteAbi(VALID_ABI);
    fireEvent.change(screen.getByLabelText('Contract name (optional)'), {
      target: { value: 'C' },
    });
    await user.click(screen.getByRole('button', { name: 'Mark as trusted locally' }));

    expect(await screen.findByText(/Local trust mark saved/)).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(`/api/chains/1/contracts/${ADDRESS}/verify/manual`, {
      abi: VALID_ABI,
      name: 'C',
    });
  });

  it('shows the admin-token hint on 403', async () => {
    const user = userEvent.setup();
    vi.mocked(post).mockRejectedValue(new ApiError('Forbidden', 403));
    renderPanel();

    pasteAbi(VALID_ABI);
    await user.click(screen.getByRole('button', { name: 'Mark as trusted locally' }));

    expect(
      await screen.findByText(/Requires admin token — set it via ⚙️ RPC → Admin token/),
    ).toBeInTheDocument();
  });

  it('attributes a connection failure to the explorer API', async () => {
    const user = userEvent.setup();
    vi.mocked(post).mockRejectedValue(new ApiError('backend unconnected', 0));
    renderPanel();

    pasteAbi(VALID_ABI);
    await user.click(screen.getByRole('button', { name: 'Mark as trusted locally' }));

    expect(await screen.findByText(/explorer API is unreachable/)).toBeInTheDocument();
  });

  it('remove mode: DELETEs the mark and refetches on success', async () => {
    const onChanged = vi.fn();
    const user = userEvent.setup();
    render(<ManualVerifyPanel chainId={1} address={ADDRESS} marked={true} onChanged={onChanged} />);

    await user.click(await screen.findByRole('button', { name: 'Remove local trust mark' }));

    expect(await screen.findByText(/Local trust mark removed/)).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(del).toHaveBeenCalledWith(`/api/chains/1/contracts/${ADDRESS}/verify/manual`);
  });

  it('remove mode: names a 404 in plain words without refetching', async () => {
    const onChanged = vi.fn();
    const user = userEvent.setup();
    vi.mocked(del).mockRejectedValue(new ApiError('Not found', 404));
    render(<ManualVerifyPanel chainId={1} address={ADDRESS} marked={true} onChanged={onChanged} />);

    await user.click(await screen.findByRole('button', { name: 'Remove local trust mark' }));

    expect(await screen.findByText(/No manual mark was found/)).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });
});
