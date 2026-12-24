import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { toast } from 'haze-ui';

import { DataTable, Pagination } from '@/components/ui/DataTable';
import { RefreshButton } from '@/components/ui/RefreshButton';
import { TxStatusBadge } from '@/components/ui/TxStatusBadge';
import { NewBlocksNotice } from '@/components/ui/NewBlocksNotice';
import { AddressQr } from '@/components/ui/AddressQr';
import { RawJsonCard } from '@/components/ui/RawJson';
import { UnitToggle } from '@/components/ui/UnitToggle';
import { SegmentedProgressBar, type Segment } from '@/components/ui/SegmentedProgressBar';
import {
  TokenFactsRows,
  TokenStandardBadge,
} from '@/components/ui/TokenOverviewFacts';
import { TracedProgress } from '@/components/TracedProgress';
import { NftThumb } from '@/components/ui/NftThumb';
import { setLocale } from '@/i18n/locale';

const segment = (over: Partial<Segment> = {}): Segment => ({
  rangeId: 1,
  fromBlock: 100,
  toBlock: 100,
  currentBlock: null,
  status: 'completed',
  progress: 100,
  ...over,
});

describe('shared UI primitives (zh-CN)', () => {
  it('localizes DataTable Pagination and switches live', () => {
    setLocale('zh-CN');
    render(
      <div>
        <DataTable>
          <thead>
            <tr>
              <th>区块</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>1</td>
            </tr>
          </tbody>
        </DataTable>
        <Pagination page={2} hasPrev hasNext onPrev={() => undefined} onNext={() => undefined} />
      </div>,
    );

    expect(screen.getByText('第 2 页')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上一页' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '下一页' })).toBeInTheDocument();

    act(() => {
      setLocale('en');
    });
    expect(screen.getByText('Page 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prev' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
  });

  it('keeps explicit Pagination labels verbatim in zh-CN', () => {
    setLocale('zh-CN');
    render(
      <Pagination
        page={1}
        pageInfo="50 / 页"
        hasPrev={false}
        hasNext
        onPrev={() => undefined}
        onNext={() => undefined}
        prevLabel="较新"
        nextLabel="较早"
      />,
    );
    expect(screen.getByText('50 / 页')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '较新' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '较早' })).toBeInTheDocument();
  });

  it('localizes TxStatusBadge, RefreshButton and NewBlocksNotice', () => {
    setLocale('zh-CN');

    const badges = render(
      <div>
        <TxStatusBadge status={1} hasBlock />
        <TxStatusBadge status={0} hasBlock />
        <TxStatusBadge status={undefined} hasBlock />
        <TxStatusBadge status={null} hasBlock={false} />
      </div>,
    );
    expect(screen.getByText('成功')).toBeInTheDocument();
    expect(screen.getByText('失败')).toBeInTheDocument();
    expect(screen.getByText('未知')).toBeInTheDocument();
    expect(screen.getByText('待处理')).toBeInTheDocument();
    badges.unmount();

    const refresh = render(<RefreshButton onClick={() => undefined} fetching />);
    expect(screen.getByRole('button', { name: '刷新中…' })).toBeDisabled();
    refresh.rerender(<RefreshButton onClick={() => undefined} fetching={false} />);
    expect(screen.getByRole('button', { name: '↻ 刷新' })).toBeInTheDocument();
    refresh.unmount();

    const notice = render(
      <NewBlocksNotice count={10} refreshing={false} onRefresh={() => undefined} />,
    );
    expect(screen.getByText('新增 10 个区块 —')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '刷新' })).toBeInTheDocument();
    notice.rerender(<NewBlocksNotice count={1} refreshing={false} onRefresh={() => undefined} />);
    expect(screen.getByText('新增 1 个区块 —')).toBeInTheDocument();

    act(() => {
      setLocale('en');
    });
    expect(screen.getByText('1 new block —')).toBeInTheDocument();
  });

  it('localizes AddressQr chrome and copy feedback under zh-CN', async () => {
    setLocale('zh-CN');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(<AddressQr address="0x1234567890abcdef1234567890abcdef12345678" />);
    const button = screen.getByTestId('address-qr-button');
    expect(button).toHaveAttribute('aria-label', '显示此地址的二维码');
    expect(button).toHaveAttribute('title', '显示此地址的二维码');

    fireEvent.click(button);
    expect(await screen.findByText('扫码在钱包中打开')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '复制地址' })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('address-qr-copy'));
    await waitFor(() =>
      expect(vi.mocked(toast.info)).toHaveBeenCalledWith('地址已复制到剪贴板！', {
        duration: 2000,
      }),
    );
  });

  it('localizes RawJson status/retry copy and the generic failure fallback', async () => {
    setLocale('zh-CN');
    const load = vi.fn(async () => {
      throw new Error('');
    });
    render(
      <RawJsonCard
        title="原始 JSON"
        identity="1:0xabc"
        fetchers={[{ label: '回执', load }]}
      />,
    );
    fireEvent.click(screen.getByTestId('raw-json-header'));
    expect(await screen.findByText('请求失败。')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试 回执' })).toBeInTheDocument();
  });

  it('localizes UnitToggle, SegmentedProgressBar and TokenOverviewFacts', () => {
    setLocale('zh-CN');

    const unit = render(<UnitToggle symbol="ETH" />);
    expect(screen.getByRole('group', { name: '数值单位' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gwei' })).toBeInTheDocument();
    unit.unmount();

    const bar = render(<SegmentedProgressBar segments={[segment()]} />);
    const track = document.querySelector<HTMLElement>('[data-tooltip]');
    expect(track?.dataset.tooltip).toBe('100 - 100（已完成）');
    expect(screen.getByText('已完成')).toBeInTheDocument();
    expect(screen.getByText('索引中')).toBeInTheDocument();
    bar.rerender(<SegmentedProgressBar segments={[]} />);
    expect(screen.getByText('未定义索引范围')).toBeInTheDocument();
    bar.unmount();

    render(
      <div>
        <TokenStandardBadge isErc20={false} />
        <TokenFactsRows
          classification={{
            isErc20: false,
            name: 'Thing',
            symbol: 'THG',
            decimals: null,
            totalSupply: 1000n,
          }}
        />
      </div>,
    );
    expect(screen.getByText('代币（标准未知——可能是 ERC-721）')).toBeInTheDocument();
    expect(screen.getByText('名称')).toBeInTheDocument();
    expect(screen.getByText('符号')).toBeInTheDocument();
    expect(screen.getByText('总供应量')).toBeInTheDocument();
    expect(screen.getByText('（原始基础单位——精度未知）')).toBeInTheDocument();

    const traced = render(<TracedProgress settled={1234} total={2000} />);
    expect(screen.getByText('已追踪 2,000 笔交易中的 1,234 笔…')).toBeInTheDocument();
    traced.unmount();

    render(<NftThumb src={null} alt="nft" className="thumb" />);
    expect(screen.getByTitle('无图片')).toBeInTheDocument();
  });
});
