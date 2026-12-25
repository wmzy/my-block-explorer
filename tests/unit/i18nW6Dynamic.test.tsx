import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, View, createRoutes } from '@native-router/react';
import { encodeErrorResult, parseAbi } from 'viem';

import { setLocale } from '@/i18n/locale';
import { localizedOpcodeDescription } from '@/i18n/opcodes/describe';
import { formatDateTime, formatDuration, formatRelativeTime } from '@/util/format';
import { formatDayTick } from '@/views/Charts/chartSvg';
import { formatEtaDuration } from '@/components/events/indexingRangeManager/eta';
import { UsdValue } from '@/components/ui/UsdValue';
import { formatContractCallError } from '@/util/contractResult';
import { describeCallError, describeRevertedCall, parseFunctionArgs } from '@/util/paramParsing';
import { parseStateOverrideInput } from '@/views/Contract/stateOverrideInput';
import { describeApiError } from '@/util/adminGate';
import { ApiError } from '@/util/apiError';
import { scanAbiRisks } from '@/util/abiRiskScan';
import { parseBackup } from '@/util/localBackup';
import { DocumentTitle, deriveDocumentTitle, deriveMetaDescription } from '@/views';

const TX_HASH = '0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd';

const metaContent = (attribute: 'name' | 'property', key: string): string | null =>
  document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`)?.content ?? null;

beforeEach(() => {
  document.title = '';
  document.head
    .querySelectorAll('meta[property^="og:"], meta[name="twitter:card"]')
    .forEach(tag => tag.remove());
});

afterEach(() => {
  vi.useRealTimers();
});

describe('i18n W6 time formatting', () => {
  it('formats relative times, durations, dates and ETA in Chinese', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-01T12:00:00.000Z'));
    setLocale('zh-CN');

    expect(formatRelativeTime('2026-10-01T11:59:30.000Z')).toBe('刚刚');
    expect(formatRelativeTime('2026-10-01T11:30:00.000Z')).toBe('30 分钟前');
    expect(formatRelativeTime('2026-10-01T09:00:00.000Z')).toBe('3 小时前');
    expect(formatRelativeTime('2026-09-29T12:00:00.000Z')).toBe('2 天前');
    expect(formatRelativeTime('2026-10-01T13:30:00.000Z')).toBe('1 小时 30 分后');

    expect(formatDuration(45)).toBe('45 秒');
    expect(formatDuration(90)).toBe('1 分 30 秒');
    expect(formatDuration(3660)).toBe('1 小时 1 分');
    expect(formatDuration(90_000)).toBe('1 天 1 小时');

    expect(formatEtaDuration(45_000)).toBe('45 秒');
    expect(formatEtaDuration(15 * 60_000)).toBe('15 分');
    expect(formatEtaDuration(2 * 3_600_000 + 5 * 60_000)).toBe('2 小时 5 分');
    expect(formatEtaDuration(2 * 86_400_000 + 3 * 3_600_000)).toBe('2 天 3 小时');

    const iso = '2026-11-09T14:03:05.000Z';
    expect(formatDateTime(iso)).toBe(
      new Date(iso).toLocaleString('zh-CN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }),
    );
    expect(formatDayTick(Date.UTC(2026, 10, 9))).toBe(
      new Intl.DateTimeFormat('zh-CN', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(Date.UTC(2026, 10, 9))),
    );
  });

  it('re-renders the UsdValue price-age title live on a locale switch', () => {
    const price = { usd: 2740.68, fetchedAt: Date.now() };
    render(<UsdValue usd={2740.68} price={price} />);

    expect(screen.getByText('$2,740.68')).toHaveAttribute(
      'title',
      expect.stringContaining('Price via DefiLlama · updated'),
    );

    act(() => setLocale('zh-CN'));

    expect(screen.getByText('$2,740.68')).toHaveAttribute(
      'title',
      expect.stringContaining('价格来自 DefiLlama · 更新于'),
    );

    act(() => setLocale('en'));
    expect(screen.getByText('$2,740.68')).toHaveAttribute(
      'title',
      expect.stringContaining('Price via DefiLlama · updated'),
    );
  });
});

describe('i18n W6 error formatting', () => {
  it('localizes contract call errors, argument validation and state overrides', () => {
    setLocale('zh-CN');

    expect(formatContractCallError(null)).toBe('发生未知错误');
    expect(describeCallError(new ApiError('contract source unavailable', 502))).toBe(
      'API 错误（502）：contract source unavailable',
    );
    expect(describeCallError(new TypeError('fetch failed'))).toBe('网络错误：fetch failed');
    expect(describeCallError(null)).toBe('未知错误');

    const errorAbi = parseAbi([
      'error InsufficientBalance(uint256 available, uint256 required)',
    ]);
    const revertData = encodeErrorResult({
      abi: errorAbi,
      errorName: 'InsufficientBalance',
      args: [100n, 250n],
    });
    const inner = Object.assign(new Error('RPC error'), { data: revertData });
    const revertError = new Error('The contract function "withdraw" reverted.', { cause: inner });
    expect(describeRevertedCall(revertError, errorAbi)).toBe(
      '合约函数回滚：InsufficientBalance(100, 250)',
    );

    const parsed = parseFunctionArgs(
      [
        { name: 'owner', type: 'address' },
        { name: '', type: 'uint256' },
        { name: 'ids', type: 'uint256[2]' },
        { name: 'flag', type: 'bool' },
      ],
      ['nope', 'abc', '1', 'yes'],
      [4],
    );
    expect(parsed.fieldErrors).toEqual([
      'owner：地址无效',
      '参数 1：uint256 无效——应为整数',
      'ids：应为 2 项，实际为 1 项',
      'flag：bool 无效——请使用 true 或 false',
    ]);
    expect(
      parseFunctionArgs([{ name: 'owner', type: 'address' }], [''], [1]).fieldErrors,
    ).toEqual(['owner：必填']);

    const badOverride = parseStateOverrideInput('{"0xzz":{"balance":"0x1"}}');
    expect(badOverride).toEqual({
      ok: false,
      errors: ['stateOverride：地址键 0xzz 不是有效的十六进制地址'],
    });
    const badJson = parseStateOverrideInput('{');
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.errors[0]).toMatch(/^stateOverride：JSON 无效（/);
    }
  });

  it('localizes API guidance, ABI risk flags, backup parsing and opcode descriptions', () => {
    setLocale('zh-CN');

    expect(
      describeApiError(new ApiError('Invalid admin token.', 403), 'fallback'),
    ).toBe(
      'Invalid admin token. — 请在 ⚙️ RPC 面板的“管理员令牌”中设置（保存在本浏览器）',
    );

    const abi = JSON.stringify([
      { type: 'function', name: 'mint', inputs: [], stateMutability: 'nonpayable' },
      { type: 'function', name: 'pause', inputs: [], stateMutability: 'nonpayable' },
      { type: 'function', name: 'unpause', inputs: [], stateMutability: 'nonpayable' },
    ]);
    const flags = scanAbiRisks(abi);
    expect(flags?.map(flag => flag.label)).toEqual(['铸造', '可暂停']);
    expect(flags?.[0]?.detail).toBe('存在铸造函数——供应量可被改变');

    expect(parseBackup('not json')).toEqual({
      ok: false,
      error: { kind: 'not_json', message: '该文件不是有效的 JSON。' },
    });

    expect(localizedOpcodeDescription('Addition modulo 2^256.', 'ADD')).toBe(
      '模 2^256 加法。',
    );
    expect(localizedOpcodeDescription('Push a 2-byte constant onto the stack.', 'PUSH2')).toBe(
      '将 2 字节常量压入栈。',
    );
    expect(localizedOpcodeDescription('Undefined opcode.', 'INVALID')).toBe(
      '未定义的操作码。',
    );
  });
});

describe('i18n W6 document titles and share meta', () => {
  it('derives Chinese document titles and descriptions with chain names preserved', () => {
    expect(deriveDocumentTitle(`/chain/1/tx/${TX_HASH}`, '', 'zh-CN')).toBe(
      '交易 0xabcdef12… · Ethereum',
    );
    expect(deriveDocumentTitle('/chain/1/block/18000001', '', 'zh-CN')).toBe(
      '区块 #18000001 · Ethereum',
    );
    expect(deriveDocumentTitle('/chain/1', '', 'zh-CN')).toBe('Ethereum 浏览器');
    expect(deriveDocumentTitle('/chain/1/blocks', '', 'zh-CN')).toBe('Ethereum 区块');
    expect(deriveDocumentTitle('/chain/1/pending', '', 'zh-CN')).toBe(
      '待处理交易 · Ethereum',
    );
    expect(deriveDocumentTitle('/search', '?chain=137', 'zh-CN')).toBe('搜索 · Polygon');
    expect(deriveDocumentTitle('/search', '', 'zh-CN')).toBe('搜索 · 浏览器');
    expect(deriveDocumentTitle('/about/coverage', '', 'zh-CN')).toBe(
      '数据覆盖度 — My Block Explorer',
    );
    expect(deriveDocumentTitle('/tools', '', 'zh-CN')).toBe('工具 — My Block Explorer');
    expect(deriveDocumentTitle('/help', '', 'zh-CN')).toBe('帮助 — My Block Explorer');

    expect(deriveMetaDescription('/chain/1', '', 'zh-CN')).toBe(
      '探索 Ethereum：最新区块、交易、gas 和链统计。',
    );
    expect(deriveMetaDescription(`/chain/abc/tx/${TX_HASH}`, '', 'zh-CN')).toBe(
      '查看 该链 上的交易 0xabcdef12…——区块、gas、状态和解码调用。',
    );
    expect(deriveMetaDescription('/tools', '', 'zh-CN')).toBe(
      '本浏览器提供的全部工具集中在一页——链页面、搜索、签名、SQL 控制台、运维仪表盘，以及备份与恢复的位置。',
    );
  });

  it('updates document.title and og:* live when the locale switches', () => {
    const RouteStub = () => <span data-testid="tx" />;
    const routes = createRoutes([
      { path: '/chain/:chainId/tx/:txHash', component: () => RouteStub },
    ]);
    render(
      <MemoryRouter routes={routes} initialEntries={[`/chain/1/tx/${TX_HASH}`]}>
        <DocumentTitle />
        <View />
      </MemoryRouter>,
    );

    expect(document.title).toBe('Tx 0xabcdef12… · Ethereum');
    expect(metaContent('property', 'og:title')).toBe('Tx 0xabcdef12… · Ethereum');
    expect(metaContent('property', 'og:description')).toBe(
      'View transaction 0xabcdef12… on Ethereum — block, gas, status and decoded calls.',
    );

    act(() => setLocale('zh-CN'));

    expect(document.title).toBe('交易 0xabcdef12… · Ethereum');
    expect(metaContent('property', 'og:title')).toBe('交易 0xabcdef12… · Ethereum');
    expect(metaContent('property', 'og:description')).toBe(
      '查看 Ethereum 上的交易 0xabcdef12…——区块、gas、状态和解码调用。',
    );

    act(() => setLocale('en'));

    expect(document.title).toBe('Tx 0xabcdef12… · Ethereum');
    expect(metaContent('property', 'og:description')).toBe(
      'View transaction 0xabcdef12… on Ethereum — block, gas, status and decoded calls.',
    );
  });
});
