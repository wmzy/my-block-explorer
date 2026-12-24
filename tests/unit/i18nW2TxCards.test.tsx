import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, createRoutes } from '@native-router/react';
import '@testing-library/jest-dom';

import { AccountAbstractionCard } from '@/views/Transactions/detail/AccountAbstractionCard';
import { BalanceChangesCard } from '@/views/Transactions/detail/BalanceChangesCard';
import { RevertReasonCard } from '@/views/Transactions/detail/RevertReasonCard';
import { StateDiffCard } from '@/views/Transactions/detail/StateDiffCard';
import { TxNotFoundCard } from '@/views/Transactions/detail/TxNotFoundCard';
import { createRpcClient } from '@/util/realTimeData';
import { useStorageLayout } from '@/services/contracts';
import { useTokenMetadata } from '@/services/tokenMetadata';
import { useNativeUsdPrice, useTokenUsdPrices } from '@/services/prices';
import { resetStateDiffFor } from '@/util/stateDiffRpc';
import { setLocale } from '@/i18n/locale';
import type { DecodedUserOperationEvent } from '@/util/userOpDecode';

vi.mock('@/util/realTimeData', () => ({
  createRpcClient: vi.fn(),
}));

vi.mock('@/services/contracts', () => ({
  useStorageLayout: vi.fn(),
}));

vi.mock('@/services/tokenMetadata', () => ({
  useTokenMetadata: vi.fn(),
}));

vi.mock('@/services/prices', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/prices')>();
  return { ...actual, useNativeUsdPrice: vi.fn(), useTokenUsdPrices: vi.fn() };
});

const TX_HASH = `0x${'ab'.repeat(32)}`;
const SENDER = '0x1111111111111111111111111111111111111111';
const TARGET = '0x2222222222222222222222222222222222222222';

const Blank = () => null;
const routes = createRoutes([
  { path: '/chain/:chainId/address/:address', component: () => Promise.resolve(Blank) },
  { path: '/chain/:chainId/contract/:address', component: () => Promise.resolve(Blank) },
  { path: '/chain/:chainId/tx/:txHash', component: () => Promise.resolve(Blank) },
  { path: '/chain/:chainId/blocks', component: () => Promise.resolve(Blank) },
  { path: '/search', component: () => Promise.resolve(Blank) },
]);

const requestMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();

const renderInRouter = (node: ReactNode) =>
  render(
    <MemoryRouter routes={routes} initialEntries={['/chain/1/tx/0xdeadbeef']}>
      {node}
    </MemoryRouter>,
  );

const opEvent: DecodedUserOperationEvent = {
  sender: SENDER,
  paymaster: null,
  nonce: 3n,
  success: true,
  actualGasCost: 1000n,
  actualGasUsed: 21000n,
  variant: 'v0.6/v0.7',
};

describe('transaction detail cards (zh-CN)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    resetStateDiffFor(1, TX_HASH);
    requestMock.mockReset();
    vi.mocked(createRpcClient).mockResolvedValue({ request: requestMock } as never);
    vi.mocked(useStorageLayout).mockReturnValue({
      data: undefined,
      loading: false,
      error: null,
    } as never);
    vi.mocked(useTokenMetadata).mockReturnValue(new Map());
    vi.mocked(useNativeUsdPrice).mockReturnValue(null);
    vi.mocked(useTokenUsdPrices).mockReturnValue(new Map());
  });

  it('localizes the account abstraction card with plural counts and switches live', () => {
    setLocale('zh-CN');
    const { rerender } = renderInRouter(
      <AccountAbstractionCard
        chainId={1}
        version="v0.7"
        events={[opEvent]}
        decodedOps={null}
        results={[]}
      />,
    );

    expect(screen.getByText('账户抽象（ERC-4337）')).toBeInTheDocument();
    expect(screen.getByText('1 个 UserOperation · EntryPoint v0.7')).toBeInTheDocument();
    expect(
      screen.getByText('calldata 无法解码——以下字段来自 UserOperationEvent'),
    ).toBeInTheDocument();
    expect(screen.getByText('✓ 成功')).toBeInTheDocument();
    expect(screen.getByTitle('没有 paymaster——由账户自己支付 gas')).toBeInTheDocument();
    expect(screen.getByTitle('1000 wei')).toBeInTheDocument();

    act(() => {
      setLocale('en');
    });
    expect(screen.getByText('1 UserOperation · EntryPoint v0.7')).toBeInTheDocument();
    expect(screen.getByText('✓ Success')).toBeInTheDocument();

    rerender(
      <MemoryRouter routes={routes} initialEntries={['/chain/1/tx/0xdeadbeef']}>
        <AccountAbstractionCard
          chainId={1}
          version="v0.7"
          events={[opEvent, opEvent]}
          decodedOps={null}
          results={[]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('2 UserOperations · EntryPoint v0.7')).toBeInTheDocument();
  });

  it('localizes the not-found card through rich markup and switches live', () => {
    setLocale('zh-CN');
    const onChainChange = vi.fn();
    const onRetry = vi.fn();
    renderInRouter(
      <TxNotFoundCard
        txHash={TX_HASH}
        chainId={1}
        onChainChange={onChainChange}
        onRetry={onRetry}
      />,
    );

    expect(screen.getByText('未找到交易')).toBeInTheDocument();
    expect(
      screen.getByText('Ethereum 上没有已知的此哈希对应的交易。这通常意味着以下三种情况之一：'),
    ).toBeInTheDocument();
    expect(screen.getByText('仍在等待确认。')).toBeInTheDocument();
    expect(screen.getByText(/交易哈希只存在于签名它的那条链上。/)).toBeInTheDocument();
    expect(screen.getByText(/请稍等片刻，然后/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Polygon' }));
    expect(onChainChange).toHaveBeenCalledWith(137);
    expect(screen.getByRole('link', { name: '跨链搜索' })).toHaveAttribute('href', '/search');

    act(() => {
      setLocale('en');
    });
    expect(screen.getByText('Transaction Not Found')).toBeInTheDocument();
    expect(screen.getByText('Still pending.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'try again' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'search across chains' })).toBeInTheDocument();
  });

  it('localizes the revert reason card and switches live', async () => {
    vi.mocked(createRpcClient).mockResolvedValue({
      call: vi.fn().mockRejectedValue(new Error('execution reverted')),
    } as never);
    setLocale('zh-CN');
    renderInRouter(
      <RevertReasonCard
        chainId={1}
        txHash={TX_HASH}
        toAddress={TARGET}
        fromAddress={SENDER}
        inputData="0x12345678"
        blockNumber="100"
        gasLimit="100000"
        abi={null}
      />,
    );

    expect(screen.getByText('回滚原因（尽力而为）')).toBeInTheDocument();
    expect(await screen.findByText(/原因不可用——重放该调用没有返回回滚字符串/)).toBeInTheDocument();
    expect(
      screen.getByText('基于区块末状态重放——同一区块中更早的交易可能改变结果。'),
    ).toBeInTheDocument();

    act(() => {
      setLocale('en');
    });
    expect(screen.getByText('Revert Reason (best effort)')).toBeInTheDocument();
    expect(screen.getByText(/Reason unavailable — replaying the call did not return/)).toBeInTheDocument();
  });

  it('localizes the empty state-diff and populated balance-changes cards', async () => {
    setLocale('zh-CN');
    requestMock.mockResolvedValueOnce({ pre: {}, post: {} });
    renderInRouter(<StateDiffCard chainId={1} txHash={TX_HASH} />);

    expect(screen.getByText('状态变更')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('state-diff-header'));
    expect(await screen.findByTestId('state-diff-empty')).toHaveTextContent('未报告任何状态变更。');

    requestMock.mockResolvedValue({
      pre: { [SENDER]: { balance: '0x1bc16d674ec80000', nonce: 5 } },
      post: { [SENDER]: { balance: '0xde0b6b3a7640000', nonce: 6 } },
    });
    resetStateDiffFor(1, TX_HASH);
    renderInRouter(<BalanceChangesCard chainId={1} txHash={TX_HASH} transfers={[]} />);

    expect(screen.getByText('余额变化')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('balance-changes-header'));
    expect(await screen.findByText('1 个地址 · 1 项变化')).toBeInTheDocument();
    expect(screen.getByTestId('balance-changes-caveat')).toHaveTextContent(
      '只包含此交易触及的余额。代币行是 Transfer 事件的净变化；不读取代币在变化前后的余额。',
    );
    expect(screen.getByText('变化前 → 变化后')).toBeInTheDocument();
  });
});
