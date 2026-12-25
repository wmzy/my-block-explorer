import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { ApiError } from '@/util/apiError';
import { clearAllCaches } from '@/util/useQuery';
import type { ScanJob } from '@/services/addressScan';
import type { IndexSourceListResponse } from '@/services/indexSources';
import { DeepScan } from '@/views/Address/DeepScan';
import { IndexSourceControl } from '@/views/Address/IndexSourceControl';
import { setLocale } from '@/i18n/locale';

type IndexSourceQueryMock = {
  data: IndexSourceListResponse | undefined;
  loading: boolean;
  fetching: boolean;
  error: Error | undefined;
  refetch: () => void;
};

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  del: vi.fn(),
  addIndexSource:
    vi.fn<
      (
        chainId: number,
        url: string,
        address?: string,
      ) => Promise<{ success: boolean; action?: string }>
    >(),
  removeIndexSource: vi.fn<(chainId: number) => Promise<{ success: boolean }>>(),
  indexSources: null as IndexSourceQueryMock | null,
}));

vi.mock('@/util/http', () => ({
  get: (...args: unknown[]) => mocks.get(...args),
  post: (...args: unknown[]) => mocks.post(...args),
  put: vi.fn(),
  del: (...args: unknown[]) => mocks.del(...args),
  api: { pipe: () => ({}) },
  longRunningApi: { pipe: () => ({}) },
  withSignal: (o: unknown) => o,
  isBackendUnreachable: (e: unknown) => e instanceof ApiError && e.status === 0,
}));

vi.mock('@/services/indexSources', () => ({
  useIndexSources: () => mocks.indexSources,
  addIndexSource: mocks.addIndexSource,
  removeIndexSource: mocks.removeIndexSource,
}));

const CHAIN_ID = 1;
const ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';
const SCAN_URL = `/api/chains/${CHAIN_ID}/addresses/${ADDRESS}/scan`;

const runningJob: ScanJob = {
  status: 'running',
  fromBlock: 0,
  toBlock: 20_000_000,
  cursorBlock: 1_234_567,
  blocksWalked: 1_234_568,
  blocksTotal: 20_000_001,
  txsFound: 42,
  errorMessage: null,
  coverage: null,
  updatedAt: '2026-09-24T00:00:00.000Z',
  tracesRequested: false,
  tracesSupported: null,
  tracesRecorded: 0,
};

const envelope = (job: ScanJob | null) => (job === null ? null : { job });

const renderPanel = (txPayload: unknown = { transactions: [], total: 0 }) =>
  render(<DeepScan chainId={CHAIN_ID} address={ADDRESS} txPayload={txPayload} />);

const settle = () =>
  act(async () => {
    await Promise.resolve();
  });

const resetDeepScanMocks = () => {
  vi.clearAllMocks();
  clearAllCaches();
  mocks.get.mockReset();
  mocks.post.mockReset();
  mocks.del.mockReset();
};

const BLOCKSCOUT = {
  chainId: 1,
  name: 'Blockscout',
  baseUrl: 'https://eth.blockscout.com/api',
  host: 'eth.blockscout.com',
  notes: 'Keyless public Blockscout instance — rate limits apply.',
};

const DB_SOURCE = {
  chainId: 1,
  host: 'eth.blockscout.com',
  baseUrl: 'https://eth.blockscout.com/api',
  origin: 'db' as const,
  updatedAt: '2026-12-24T00:00:00.000Z',
};

const ENV_SOURCE = {
  chainId: 1,
  host: 'api.routescan.io',
  baseUrl: 'https://api.routescan.io/v2/network/mainnet/evm/1/etherscan/api',
  origin: 'env' as const,
};

const setIndexQuery = (overrides: Partial<IndexSourceQueryMock> = {}) => {
  mocks.indexSources = {
    data: { sources: [], catalog: [BLOCKSCOUT] },
    loading: false,
    fetching: false,
    error: undefined,
    refetch: vi.fn(),
    ...overrides,
  };
};

const renderControl = () => {
  const onChanged = vi.fn();
  const view = render(<IndexSourceControl chainId={1} address={ADDRESS} onChanged={onChanged} />);
  return { onChanged, unmount: view.unmount };
};

describe('DeepScan panel in zh-CN', () => {
  beforeEach(resetDeepScanMocks);

  it('renders the no-job intro, labels, hints and validation in Chinese and keeps the POST body', async () => {
    setLocale('zh-CN');
    mocks.get.mockResolvedValue(envelope(null));
    renderPanel();
    await settle();

    expect(screen.getByRole('heading', { name: '深度扫描' })).toBeInTheDocument();
    expect(
      screen.getByText(
        '深度扫描从一个起始区块开始遍历链并验证余额检查点——对于以创世区块为起点的遍历，它会把此地址的覆盖度从“发现”升级为“完整”。',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('深度扫描起始区块')).toHaveAttribute(
      'placeholder',
      '起始区块（默认：0——最早）',
    );
    expect(screen.getByTestId('deep-scan-start')).toHaveTextContent('开始深度扫描');
    expect(
      screen.getByText('记录内部交易（较慢——会对遍历停留的每个区块进行追踪）'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('非创世起始的扫描永远无法声称覆盖度完整——起始区块之前的活动仍然无法验证。'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        '“记录内部交易”只捕获此地址发生变化的区块中的内部调用——未扫描区块中无关交易里的内部调用不会被记录。',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('需要支持归档的 RPC：公共非归档节点会拒绝遍历所依赖的历史余额读取。'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('遍历仅在浏览器后端（本地进程）运行时进行；重启期间会暂停，之后会继续。'),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('深度扫描起始区块'), {
      target: { value: '-7' },
    });
    expect(screen.getByTestId('deep-scan-start')).toBeDisabled();
    expect(screen.getByText('起始区块必须是非负整数。')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('深度扫描起始区块'), {
      target: { value: '5000' },
    });
    expect(screen.getByTestId('deep-scan-start')).toBeEnabled();
    mocks.post.mockResolvedValue(envelope({ ...runningJob, status: 'pending', fromBlock: 5000 }));
    fireEvent.click(screen.getByTestId('deep-scan-start'));
    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith(SCAN_URL, { fromBlock: 5000 }, expect.anything()),
    );
  });

  it('renders a running job with Chinese status, progress, counters and the honest no-estimate line', async () => {
    setLocale('zh-CN');
    mocks.get.mockResolvedValue(envelope(runningJob));
    renderPanel();
    await settle();

    expect(screen.getByTestId('deep-scan-status').textContent).toContain(
      '运行中——正在向前遍历并验证余额检查点',
    );
    expect(screen.getByTestId('deep-scan-progress').textContent).toBe(
      '已遍历 1,234,568 / 20,000,001 个区块（6.2%）——当前游标位于区块 1,234,567',
    );
    expect(screen.getByTestId('deep-scan-txs').textContent).toBe('已发现交易：42');
    expect(screen.getByTestId('deep-scan-eta').textContent).toBe(
      '剩余时间：尚无可靠估算（需要实测的遍历速率）',
    );
    expect(screen.getByTestId('deep-scan-pause')).toHaveTextContent('暂停');
    expect(screen.getByTestId('deep-scan-delete')).toHaveTextContent('删除任务');
    expect(screen.getByTestId('deep-scan-delete')).toHaveAttribute(
      'title',
      '删除该扫描任务及其持久化的结果（合并后的交易列表将失去这些结果）。',
    );

    mocks.post.mockResolvedValue(envelope({ ...runningJob, status: 'paused' }));
    fireEvent.click(screen.getByTestId('deep-scan-pause'));
    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith(`${SCAN_URL}/pause`, {}, expect.anything()),
    );
  });

  it('labels traces recording and its honest refusal in Chinese', async () => {
    setLocale('zh-CN');
    mocks.get.mockResolvedValue(
      envelope({
        ...runningJob,
        tracesRequested: true,
        tracesSupported: true,
        tracesRecorded: 1_234,
      }),
    );
    const view = renderPanel();
    await settle();
    expect(screen.getByTestId('deep-scan-traces').textContent).toBe('已记录内部交易：1,234');
    view.unmount();

    clearAllCaches();
    mocks.get.mockResolvedValue(
      envelope({
        ...runningJob,
        tracesRequested: true,
        tracesSupported: false,
        tracesRecorded: 0,
      }),
    );
    renderPanel();
    await settle();
    expect(screen.getByTestId('deep-scan-traces').textContent).toBe(
      '此 RPC 不支持追踪——遍历已在没有追踪的情况下继续',
    );
  });

  it('renders paused, errored, finished-partial and genesis-complete jobs in Chinese', async () => {
    setLocale('zh-CN');
    mocks.get.mockResolvedValue(envelope({ ...runningJob, status: 'paused' }));
    const paused = renderPanel();
    await settle();
    expect(screen.getByTestId('deep-scan-status').textContent).toContain(
      '已暂停——进度保存在服务器上；点击“继续”以接着进行',
    );
    expect(screen.getByTestId('deep-scan-resume')).toHaveTextContent('继续');
    expect(screen.getByTestId('deep-scan-catchup')).toHaveTextContent('追平至最新');
    expect(screen.queryByTestId('deep-scan-complete')).not.toBeInTheDocument();
    paused.unmount();

    clearAllCaches();
    mocks.get.mockResolvedValue(
      envelope({
        ...runningJob,
        status: 'error',
        errorMessage: 'provider: historical state not available',
      }),
    );
    const errored = renderPanel();
    await settle();
    expect(screen.getByTestId('deep-scan-status').textContent).toContain(
      '已出错——遍历已停止；见下方消息',
    );
    expect(screen.getByTestId('deep-scan-error').textContent).toContain(
      'provider: historical state not available',
    );
    expect(screen.getByTestId('deep-scan-resume')).toBeInTheDocument();
    errored.unmount();

    clearAllCaches();
    mocks.get.mockResolvedValue(
      envelope({
        ...runningJob,
        fromBlock: 9_000_000,
        status: 'complete',
        cursorBlock: 20_000_000,
        blocksWalked: 11_000_001,
        blocksTotal: 11_000_001,
        coverage: null,
      }),
    );
    const partial = renderPanel();
    await settle();
    expect(screen.getByTestId('deep-scan-status').textContent).toContain(
      '已完成——遍历已到达结束边界',
    );
    expect(screen.queryByTestId('deep-scan-complete')).not.toBeInTheDocument();
    expect(screen.getByTestId('deep-scan-progress').textContent).toContain(
      '已遍历 11,000,001 / 11,000,001 个区块（100.0%）',
    );
    expect(
      screen.getByText(
        '遍历已完成（区块 9,000,000–20,000,000），但覆盖度仍为“发现”——非创世起始无法证明区块 9,000,000 之前没有任何活动。',
      ),
    ).toBeInTheDocument();
    partial.unmount();

    clearAllCaches();
    mocks.get.mockResolvedValue(
      envelope({
        ...runningJob,
        status: 'complete',
        cursorBlock: 20_000_000,
        blocksWalked: 20_000_001,
        blocksTotal: 20_000_001,
        coverage: 'complete',
      }),
    );
    renderPanel();
    await settle();
    expect(screen.getByTestId('deep-scan-complete').textContent).toBe(
      '深度扫描已完成——从创世区块（0）到区块 20,000,000 的每个区块都已被遍历并验证。此地址在此列表之外不存在其它外部交易：这是本产品唯一可证明的“完整”覆盖度……截至区块 20,000,000。',
    );
  });

  it('shows the conflict offer and the client-authored failure fallback in Chinese', async () => {
    setLocale('zh-CN');
    mocks.get.mockResolvedValue(envelope(null));
    renderPanel();
    await settle();

    mocks.post.mockRejectedValueOnce(
      new ApiError('A scan job already exists with different bounds', 400, 'scan_conflict'),
    );
    fireEvent.click(screen.getByTestId('deep-scan-start'));
    await waitFor(() => expect(screen.getByTestId('deep-scan-conflict')).toBeInTheDocument());
    expect(screen.getByTestId('deep-scan-conflict').textContent).toContain(
      'A scan job already exists with different bounds',
    );
    expect(
      screen.getByText('重启会替换任务的边界，并重置此地址的全部进度和已发现的结果。'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('deep-scan-force-restart')).toHaveTextContent(
      '重启深度扫描（重置进度）',
    );

    mocks.post.mockRejectedValueOnce(new TypeError('network exploded'));
    fireEvent.click(screen.getByTestId('deep-scan-force-restart'));
    await waitFor(() =>
      expect(screen.getByTestId('deep-scan-action-error')).toHaveTextContent('启动深度扫描失败。'),
    );
  });

  it('keeps the no-job intro while the status GET is pending or fails (pre-i18n behavior)', async () => {
    setLocale('zh-CN');
    mocks.get.mockReturnValue(new Promise(() => undefined));
    const pending = renderPanel();
    await settle();
    expect(
      screen.getByText(
        '深度扫描从一个起始区块开始遍历链并验证余额检查点——对于以创世区块为起点的遍历，它会把此地址的覆盖度从“发现”升级为“完整”。',
      ),
    ).toBeInTheDocument();
    pending.unmount();

    clearAllCaches();
    mocks.get.mockRejectedValue(new ApiError('backend down', 500));
    renderPanel();
    await settle();
    expect(
      screen.getByText(
        '深度扫描从一个起始区块开始遍历链并验证余额检查点——对于以创世区块为起点的遍历，它会把此地址的覆盖度从“发现”升级为“完整”。',
      ),
    ).toBeInTheDocument();
  });
});

describe('DeepScan ETA and live language switching', () => {
  const tick = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  const walking = (cursorBlock: number): ScanJob => ({
    ...runningJob,
    toBlock: 200_000,
    blocksTotal: 200_001,
    cursorBlock,
    blocksWalked: cursorBlock + 1,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    clearAllCaches();
    mocks.get.mockReset();
    mocks.post.mockReset();
    mocks.del.mockReset();
  });

  afterEach(() => {
    clearAllCaches();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps the sampled ETA honest in English, then re-renders it live in Chinese', async () => {
    mocks.get
      .mockResolvedValueOnce(envelope(walking(150_000)))
      .mockResolvedValueOnce(envelope(walking(160_000)))
      .mockResolvedValue(envelope(walking(170_000)));
    renderPanel();
    await tick(0);
    expect(screen.getByTestId('deep-scan-eta').textContent).toBe(
      'Remaining time: no honest estimate yet (needs a measured walking rate)',
    );

    await tick(3_000);
    expect(screen.getByTestId('deep-scan-eta').textContent).toBe(
      'Remaining time: no honest estimate yet (needs a measured walking rate)',
    );

    await tick(3_000);
    expect(screen.getByTestId('deep-scan-eta').textContent).toBe(
      '~9s remaining (est. — 3333.3 blocks/s sampled)',
    );

    act(() => setLocale('zh-CN'));
    expect(screen.getByTestId('deep-scan-eta').textContent).toBe(
      '预计剩余 ~9 秒（基于抽样速率 3333.3 区块/秒）',
    );
    expect(screen.getByTestId('deep-scan-status').textContent).toContain(
      '运行中——正在向前遍历并验证余额检查点',
    );
    expect(screen.getByTestId('deep-scan-pause')).toHaveTextContent('暂停');
  });

  it('re-renders a mounted paused job and its catch-up notice live from English to Chinese', async () => {
    vi.useRealTimers();
    mocks.get.mockResolvedValue(envelope({ ...runningJob, status: 'paused' }));
    renderPanel();
    await settle();

    expect(screen.getByTestId('deep-scan-status').textContent).toBe(
      'Paused — progress is kept on the server; resume to continue',
    );
    expect(screen.getByTestId('deep-scan-resume')).toHaveTextContent('Resume');
    expect(screen.getByTestId('deep-scan-delete')).toHaveTextContent('Delete job');

    mocks.post.mockRejectedValueOnce(
      new ApiError('Scan is already at the chain head', 400, 'already_caught_up'),
    );
    fireEvent.click(screen.getByTestId('deep-scan-catchup'));
    await waitFor(() =>
      expect(screen.getByTestId('deep-scan-catchup-notice').textContent).toBe(
        'Already at the chain head',
      ),
    );

    act(() => setLocale('zh-CN'));

    expect(screen.getByTestId('deep-scan-status').textContent).toBe(
      '已暂停——进度保存在服务器上；点击“继续”以接着进行',
    );
    expect(
      screen.queryByText('Paused — progress is kept on the server; resume to continue'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('deep-scan-resume')).toHaveTextContent('继续');
    expect(screen.getByTestId('deep-scan-catchup')).toHaveTextContent('追平至最新');
    expect(screen.getByTestId('deep-scan-delete')).toHaveTextContent('删除任务');
    expect(screen.getByTestId('deep-scan-catchup-notice').textContent).toBe('已在链头');

    act(() => setLocale('en'));
    expect(screen.getByTestId('deep-scan-catchup-notice').textContent).toBe(
      'Already at the chain head',
    );
  });
});

describe('DeepScan English copy for unpinned strings', () => {
  beforeEach(resetDeepScanMocks);

  it('keeps errored, finished-partial lines and the delete tooltip byte-identical', async () => {
    mocks.get.mockResolvedValue(envelope({ ...runningJob, status: 'error', errorMessage: 'boom' }));
    const errored = renderPanel();
    await settle();
    expect(screen.getByTestId('deep-scan-status').textContent).toBe(
      'Errored — the walk stopped; see the message below',
    );
    expect(screen.getByTestId('deep-scan-delete')).toHaveAttribute(
      'title',
      'Deletes the scan job and its persisted findings (the merged transaction list loses them).',
    );
    errored.unmount();

    clearAllCaches();
    mocks.get.mockResolvedValue(
      envelope({
        ...runningJob,
        fromBlock: 9_000_000,
        status: 'complete',
        cursorBlock: 20_000_000,
        blocksWalked: 11_000_001,
        blocksTotal: 11_000_001,
        coverage: null,
      }),
    );
    renderPanel();
    await settle();
    expect(screen.getByTestId('deep-scan-status').textContent).toBe(
      'Complete — the walk reached its end bound',
    );
    expect(
      screen.getByText(
        'Walk finished (blocks 9,000,000–20,000,000), but coverage stays discovered — a non-genesis start cannot prove there was no activity before block 9,000,000.',
      ),
    ).toBeInTheDocument();
  });

  it('keeps the conflict restart guidance byte-identical', async () => {
    mocks.get.mockResolvedValue(envelope(null));
    renderPanel();
    await settle();

    mocks.post.mockRejectedValueOnce(new ApiError('different bounds', 400, 'scan_conflict'));
    fireEvent.click(screen.getByTestId('deep-scan-start'));
    await waitFor(() => expect(screen.getByTestId('deep-scan-force-restart')).toBeInTheDocument());
    expect(
      screen.getByText(
        'Restarting replaces the job\'s bounds and resets all progress and findings for this address.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByTestId('deep-scan-force-restart')).toHaveTextContent(
      'Restart deep scan (reset progress)',
    );
    expect(screen.getByTestId('deep-scan-conflict').textContent).toContain('different bounds');
  });
});

describe('IndexSourceControl in zh-CN', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setIndexQuery();
    mocks.addIndexSource.mockResolvedValue({ success: true, action: 'created' });
    mocks.removeIndexSource.mockResolvedValue({ success: true });
  });

  it('reports each index-source configuration in Chinese', () => {
    setLocale('zh-CN');
    const none = renderControl();
    expect(screen.getByText('历史来源：RPC 启发式扫描')).toBeInTheDocument();
    expect(screen.getByTestId('index-source-toggle')).toHaveTextContent('添加索引源');
    none.unmount();

    setIndexQuery({ data: { sources: [DB_SOURCE], catalog: [BLOCKSCOUT] } });
    const db = renderControl();
    expect(screen.getByText('索引源：eth.blockscout.com（外部索引源）')).toBeInTheDocument();
    expect(screen.getByTestId('index-source-toggle')).toHaveTextContent('更改');
    expect(screen.getByTestId('index-source-remove')).toHaveTextContent('移除');
    db.unmount();

    setIndexQuery({ data: { sources: [ENV_SOURCE], catalog: [BLOCKSCOUT] } });
    const env = renderControl();
    expect(
      screen.getByText('索引源：api.routescan.io（由服务器上的 INDEXER_TX_APIS 设置）'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('index-source-remove')).not.toBeInTheDocument();
    env.unmount();

    setIndexQuery({ data: undefined, loading: true });
    const loading = renderControl();
    expect(screen.getByText('正在检查索引源…')).toBeInTheDocument();
    loading.unmount();

    setIndexQuery({ data: undefined, error: new Error('backend down') });
    renderControl();
    expect(screen.getByText('索引源设置不可用')).toBeInTheDocument();
  });

  it('opens the panel with Chinese consent copy, label and actions, and still probes the typed URL', async () => {
    setLocale('zh-CN');
    const { onChanged } = renderControl();
    fireEvent.click(screen.getByTestId('index-source-toggle'));

    const row = screen.getByTestId('index-source-catalog-eth.blockscout.com');
    expect(row).toHaveTextContent('Blockscout — eth.blockscout.com');
    expect(row).toHaveTextContent('Keyless public Blockscout instance — rate limits apply.');
    expect(row).toHaveTextContent('地址页加载历史时，此链上的地址将被发送到 eth.blockscout.com。');
    expect(screen.getByTestId('index-source-enable-eth.blockscout.com')).toHaveTextContent('启用');

    const input = screen.getByTestId('index-source-url');
    expect(screen.getByLabelText('自定义兼容 Etherscan 的端点 URL')).toBe(input);
    expect(input).toHaveAttribute('placeholder', 'https://explorer.example/api');
    expect(
      screen.getByText('地址页加载历史时，此链上的地址将被发送到该主机。'),
    ).toBeInTheDocument();
    const addButton = screen.getByTestId('index-source-add');
    expect(addButton).toHaveTextContent('测试并启用');
    expect(addButton).toBeDisabled();

    fireEvent.change(input, { target: { value: '  https://explorer.example/api  ' } });
    expect(addButton).toBeEnabled();
    fireEvent.click(addButton);
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(mocks.addIndexSource).toHaveBeenCalledWith(1, 'https://explorer.example/api', ADDRESS);
    expect(screen.queryByTestId('index-source-panel')).not.toBeInTheDocument();
  });

  it('tells the user in Chinese when the chain has no built-in suggestions', () => {
    setLocale('zh-CN');
    setIndexQuery({ data: { sources: [], catalog: [] } });
    renderControl();
    fireEvent.click(screen.getByTestId('index-source-toggle'));
    expect(
      screen.getByText('此链没有内置建议——请在下方输入兼容 Etherscan 的端点 URL。'),
    ).toBeInTheDocument();
  });

  it('shows probe failures verbatim with a Chinese fallback', async () => {
    setLocale('zh-CN');
    mocks.addIndexSource.mockRejectedValueOnce(
      new ApiError('Endpoint did not answer the Etherscan-compatible probe', 422),
    );
    renderControl();
    fireEvent.click(screen.getByTestId('index-source-toggle'));
    fireEvent.change(screen.getByTestId('index-source-url'), {
      target: { value: 'https://explorer.example/api' },
    });
    fireEvent.click(screen.getByTestId('index-source-add'));

    expect(await screen.findByTestId('index-source-error')).toHaveTextContent(
      'Endpoint did not answer the Etherscan-compatible probe',
    );
    expect(screen.getByTestId('index-source-panel')).toBeInTheDocument();

    mocks.addIndexSource.mockRejectedValueOnce(new Error(''));
    fireEvent.click(screen.getByTestId('index-source-add'));
    await waitFor(() =>
      expect(screen.getByTestId('index-source-error')).toHaveTextContent('未知错误'),
    );
  });

  it('shows the busy lines in Chinese while adding and while removing', async () => {
    setLocale('zh-CN');
    let resolveAdd: (value: { success: boolean }) => void = () => undefined;
    mocks.addIndexSource.mockReturnValueOnce(
      new Promise(resolve => {
        resolveAdd = resolve;
      }),
    );
    const adding = renderControl();
    fireEvent.click(screen.getByTestId('index-source-toggle'));
    fireEvent.change(screen.getByTestId('index-source-url'), {
      target: { value: 'https://explorer.example/api' },
    });
    fireEvent.click(screen.getByTestId('index-source-add'));
    expect(await screen.findByText('正在测试端点…')).toBeInTheDocument();
    expect(screen.getByTestId('index-source-add')).toBeDisabled();
    resolveAdd({ success: true });
    await waitFor(() => expect(mocks.indexSources?.refetch).toHaveBeenCalled());
    adding.unmount();

    let resolveRemove: (value: { success: boolean }) => void = () => undefined;
    mocks.removeIndexSource.mockReturnValueOnce(
      new Promise(resolve => {
        resolveRemove = resolve;
      }),
    );
    setIndexQuery({ data: { sources: [DB_SOURCE], catalog: [BLOCKSCOUT] } });
    const removing = renderControl();
    fireEvent.click(screen.getByTestId('index-source-remove'));
    expect(await screen.findByText('正在移除…')).toBeInTheDocument();
    expect(screen.getByTestId('index-source-remove')).toBeDisabled();
    resolveRemove({ success: true });
    await waitFor(() => expect(mocks.indexSources?.refetch).toHaveBeenCalled());
    removing.unmount();
  });

  it('switches a mounted control live from English to Chinese', () => {
    setIndexQuery({ data: { sources: [DB_SOURCE], catalog: [BLOCKSCOUT] } });
    renderControl();

    expect(
      screen.getByText('Index source: eth.blockscout.com (external indexer)'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('index-source-toggle')).toHaveTextContent('Change');
    fireEvent.click(screen.getByTestId('index-source-toggle'));
    expect(screen.getByLabelText('Custom Etherscan-compatible endpoint URL')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Addresses on this chain will be sent to that host when an address page loads history.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Addresses on this chain will be sent to eth.blockscout.com when an address page loads history.',
      ),
    ).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByText('索引源：eth.blockscout.com（外部索引源）')).toBeInTheDocument();
    expect(
      screen.queryByText('Index source: eth.blockscout.com (external indexer)'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('index-source-toggle')).toHaveTextContent('更改');
    expect(screen.getByTestId('index-source-remove')).toHaveTextContent('移除');
    expect(screen.getByLabelText('自定义兼容 Etherscan 的端点 URL')).toBe(
      screen.getByTestId('index-source-url'),
    );
    expect(
      screen.getByText('地址页加载历史时，此链上的地址将被发送到该主机。'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('地址页加载历史时，此链上的地址将被发送到 eth.blockscout.com。'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('index-source-add')).toHaveTextContent('测试并启用');
    expect(screen.getByTestId('index-source-enable-eth.blockscout.com')).toHaveTextContent('启用');

    act(() => setLocale('en'));
    expect(
      screen.getByText('Index source: eth.blockscout.com (external indexer)'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('index-source-toggle')).toHaveTextContent('Change');
  });
});
