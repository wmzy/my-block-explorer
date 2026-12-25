import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, createRoutes } from '@native-router/react';

import { setLocale } from '@/i18n/locale';
import { CustomAbiPanel } from '@/views/Contract/CustomAbiPanel';
import { AbiListPanel } from '@/views/Contract/AbiListPanel';
import { ReadAllGettersPanel, type ReadAllGettersState } from '@/views/Contract/ReadAllGettersPanel';
import { FunctionCallForm } from '@/views/Contract/FunctionCallForm';
import { parseStateOverrideInput } from '@/views/Contract/stateOverrideInput';
import { buildRevokeCall } from '@/views/Contract/revokeIntent';
import type { EnhancedContractFunction } from '@/util/contractAbi';

const ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';

const RouteStub = () => <span data-testid="route-stub" />;
const routes = createRoutes([{ path: '/chain/:chainId/address/:address', component: () => RouteStub }]);

const withRouter = (node: ReactNode) => render(<MemoryRouter routes={routes}>{node}</MemoryRouter>);

const getter = (name: string): EnhancedContractFunction => ({
  name,
  type: 'function',
  inputs: [],
  outputs: [{ name: '', type: 'uint256' }],
  stateMutability: 'view',
  interactionType: 'read',
  source: 'impl',
});

describe('i18n W4 interact components', () => {
  it('renders CustomAbiPanel in Chinese with validation feedback and switches live', () => {
    render(<CustomAbiPanel storedRaw="" onApply={vi.fn()} onClear={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Use custom ABI' })).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByRole('heading', { name: '使用自定义 ABI' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '校验' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '应用' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '清除' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '复制 ABI' })).toBeInTheDocument();
    expect(screen.getByText(/粘贴合约 ABI（JSON 数组）可解锁 ABI、事件与交互视图/)).toBeInTheDocument();

    const input = screen.getByLabelText('自定义 ABI JSON');
    fireEvent.change(input, { target: { value: '{bad' } });
    fireEvent.click(screen.getByRole('button', { name: '校验' }));
    expect(screen.getByRole('alert').textContent).toMatch(/^JSON 无效：/);

    fireEvent.change(input, { target: { value: '[1,2]' } });
    fireEvent.click(screen.getByRole('button', { name: '校验' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'ABI 必须是条目为对象且包含字符串 "type" 字段的 JSON 数组',
    );

    fireEvent.change(input, {
      target: {
        value: JSON.stringify([
          { type: 'constructor', inputs: [], stateMutability: 'nonpayable' },
          {
            type: 'function',
            name: 'owner',
            inputs: [],
            outputs: [],
            stateMutability: 'view',
          },
        ]),
      },
    });
    fireEvent.click(screen.getByRole('button', { name: '校验' }));
    expect(
      screen.getByText('有效 ABI：2 个条目 （忽略 1 个 constructor/fallback/receive 条目）'),
    ).toBeInTheDocument();

    act(() => setLocale('en'));

    expect(screen.getByRole('heading', { name: 'Use custom ABI' })).toBeInTheDocument();
  });

  it('renders ReadAllGettersPanel in Chinese with pluralized counts and stale note', () => {
    const getters = [getter('totalSupply'), getter('paused')];
    const doneState: ReadAllGettersState = {
      phase: 'done',
      mode: 'multicall',
      requestCount: 1,
      blockLabel: '100',
      items: [
        { func: getters[0], outcome: { status: 'success', value: 42n } },
        { func: getters[1], outcome: { status: 'failure', reason: 'reverted' } },
      ],
    };
    withRouter(
      <ReadAllGettersPanel
        getters={getters}
        state={doneState}
        onReadAll={vi.fn()}
        chainId={1}
        blockLabel="105"
      />,
    );

    expect(screen.getByRole('heading', { name: 'Read all getters' })).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByRole('heading', { name: '读取全部 getter' })).toBeInTheDocument();
    expect(
      screen.getByText(
        '2 个零参数读取函数——一次 Multicall3 aggregate3 请求；某个 getter 失败不会阻塞其他 getter。',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '读取全部 getter（2）' })).toBeInTheDocument();
    expect(screen.getByTestId('read-all-getters-meta').textContent).toContain(
      '通过 1 次 Multicall3 请求读取（aggregate3），区块 100 · 1 个失败',
    );
    expect(screen.getByTestId('read-all-getters-stale').textContent).toBe(
      '结果为区块 100 的数据——点击“读取全部 getter”以刷新至区块 105。',
    );

    act(() => setLocale('en'));

    expect(
      screen.getByTestId('read-all-getters-meta').textContent,
    ).toContain('Read in 1 Multicall3 request (aggregate3) at block 100 · 1 failed');
  });

  it('renders ReadAllGettersPanel error state in Chinese', () => {
    setLocale('zh-CN');
    withRouter(
      <ReadAllGettersPanel
        getters={[getter('totalSupply')]}
        state={{ phase: 'error', message: 'RPC down' }}
        onReadAll={vi.fn()}
        chainId={1}
        blockLabel="latest"
      />,
    );

    expect(screen.getByTestId('read-all-getters-error').textContent).toContain(
      '全部读取失败：RPC down',
    );
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
  });

  it('renders AbiListPanel categories, toolbar and footer in Chinese and switches live', () => {
    const entries = [
      {
        type: 'function',
        name: 'totalSupply',
        inputs: [],
        outputs: [{ type: 'uint256' }],
        stateMutability: 'view',
      },
      { type: 'event', name: 'Transfer', inputs: [] },
      { type: 'error', name: 'NotOwner', inputs: [] },
    ];
    render(<AbiListPanel abi={entries} rawJson={JSON.stringify(entries)} />);

    expect(screen.getByRole('button', { name: 'All (3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Raw JSON' })).toBeInTheDocument();
    expect(
      screen.getByText('Always includes 1 error definition so reverts decode'),
    ).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByRole('button', { name: '全部（3）' })).toBeInTheDocument();
    expect(screen.getAllByText('读取（1）').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('事件（1）').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('错误（1）').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('button', { name: '列表' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '原始 JSON' })).toBeInTheDocument();
    expect(screen.getByLabelText('按名称或类型筛选 ABI 条目')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('按名称或类型筛选…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '全选' })).toBeInTheDocument();
    expect(screen.getAllByText('全选').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('button', { name: '清除' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '复制所选（0）' })).toBeInTheDocument();
    expect(screen.getByText('始终包含 1 个错误定义，以便解码 revert')).toBeInTheDocument();

    act(() => setLocale('en'));

    expect(screen.getByRole('button', { name: 'All (3)' })).toBeInTheDocument();
  });

  it('renders a guessed read FunctionCallForm in Chinese and switches live', () => {
    const readFunc: EnhancedContractFunction = {
      name: 'balanceOf',
      type: 'function',
      inputs: [{ name: 'owner', type: 'address' }],
      outputs: [{ name: '', type: 'uint256' }],
      stateMutability: 'view',
      interactionType: 'read',
      source: 'impl',
      guessed: true,
    };
    render(
      <FunctionCallForm
        func={readFunc}
        onCall={vi.fn()}
        results={{}}
        errors={{}}
        loadingStates={{}}
        chainId={1}
        blockNumber=""
        contractAddress={ADDRESS}
        initialArgs={[ADDRESS]}
        defaultExpanded={true}
      />,
    );

    expect(screen.getByRole('button', { name: 'Query' })).toBeInTheDocument();
    expect(screen.getByTestId('guessed-chip')).toHaveTextContent('guessed');

    act(() => setLocale('zh-CN'));

    expect(screen.getByRole('button', { name: '查询' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('输入 address')).toBeInTheDocument();
    expect(screen.getByTestId('guessed-chip')).toHaveTextContent('推断');
    expect(screen.getByRole('button', { name: '复制为 cast' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '复制 calldata' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '复制为 viem' })).toBeInTheDocument();
    expect(screen.getByTitle('复制此调用的 ABI 编码 calldata（0x…）')).toBeInTheDocument();

    act(() => setLocale('en'));

    expect(screen.getByRole('button', { name: 'Query' })).toBeInTheDocument();
  });

  it('renders a guessed payable write form in Chinese and validates value/from fields', () => {
    const writeFunc: EnhancedContractFunction = {
      name: 'deposit',
      type: 'function',
      inputs: [],
      outputs: [],
      stateMutability: 'payable',
      interactionType: 'write',
      source: 'impl',
      guessed: true,
    };
    setLocale('zh-CN');
    render(
      <FunctionCallForm
        func={writeFunc}
        onCall={vi.fn()}
        results={{}}
        errors={{}}
        loadingStates={{}}
        chainId={1}
        blockNumber=""
        contractAddress={ADDRESS}
        defaultExpanded={true}
      />,
    );

    expect(screen.getByRole('button', { name: '模拟' })).toBeInTheDocument();
    expect(screen.getByText('价值（ETH）')).toBeInTheDocument();
    expect(screen.getByText('发送方地址（可选）')).toBeInTheDocument();
    expect(screen.getByText('状态覆盖（高级）')).toBeInTheDocument();
    expect(screen.getByText('覆盖映射（JSON）')).toBeInTheDocument();
    expect(
      screen.getByText(
        '仅应用于模拟的 eth_call——绝不会附加到钱包发送、绝不会广播、绝不会持久化。',
      ),
    ).toBeInTheDocument();
    expect(screen.getByTestId('guessed-write-warning')).toHaveTextContent(
      '推断 ABI——此函数的签名与状态可变性由字节码推断而来。发送交易前请确认其实际行为。',
    );

    const valueInput = screen.getByText('价值（ETH）').querySelector('input');
    const fromInput = screen.getByPlaceholderText('0x...');
    if (valueInput === null) throw new Error('value input missing');
    fireEvent.change(valueInput, { target: { value: 'abc' } });
    fireEvent.change(fromInput, { target: { value: 'not-an-address' } });
    fireEvent.click(screen.getByRole('button', { name: '模拟' }));

    expect(screen.getByText('无效的 ETH 数量')).toBeInTheDocument();
    expect(screen.getByText('地址无效')).toBeInTheDocument();
  });
});

describe('i18n W4 interact helpers', () => {
  it('localizes state override validation messages', () => {
    setLocale('zh-CN');

    const badJson = parseStateOverrideInput('{bad');
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.errors[0]).toMatch(/^stateOverride：JSON 无效（/);
    }

    const conflict = parseStateOverrideInput(
      JSON.stringify({ [ADDRESS]: { state: {}, stateDiff: {} } }),
    );
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) {
      expect(conflict.errors).toEqual([
        `${ADDRESS}.state：不能在同一地址上同时使用 state 与 stateDiff`,
      ]);
    }

    const empty = parseStateOverrideInput('{}');
    expect(empty.ok).toBe(true);
    if (empty.ok) {
      expect(empty.warnings).toEqual(['stateOverride：空对象——不会发送任何覆盖']);
    }
  });

  it('localizes revoke summaries for every token standard', () => {
    const erc20 = buildRevokeCall({ kind: 'erc20', token: ADDRESS, spender: ADDRESS });
    const erc721 = buildRevokeCall({
      kind: 'erc721',
      token: ADDRESS,
      spender: ADDRESS,
      tokenId: '7',
    });
    const erc1155 = buildRevokeCall({ kind: 'erc1155', token: ADDRESS, spender: ADDRESS });
    expect(erc20?.summary).toContain('sets this spender\'s allowance to zero');
    expect(erc721?.summary).toContain('clears the approval for token #7 only');
    expect(erc1155?.summary).toContain('revokes this operator\'s access');

    setLocale('zh-CN');

    const zero = '0x0000000000000000000000000000000000000000';
    expect(
      buildRevokeCall({ kind: 'erc20', token: ADDRESS, spender: ADDRESS })?.summary,
    ).toBe('approve(0x1234567890abcdef1234567890abcdef12345678, 0) 将该花费者的额度置零——标准 ERC-20 撤销操作。');
    expect(
      buildRevokeCall({
        kind: 'erc721',
        token: ADDRESS,
        spender: ADDRESS,
        tokenId: '7',
      })?.summary,
    ).toBe(
      `approve(${zero}, 7) 仅清除代币 #7 的授权——其他代币与操作员授权保持不变。`,
    );
    expect(
      buildRevokeCall({ kind: 'erc1155', token: ADDRESS, spender: ADDRESS })?.summary,
    ).toBe(
      'setApprovalForAll(0x1234567890abcdef1234567890abcdef12345678, false) 撤销该操作员访问此合约所有代币 ID 的权限。',
    );
  });
});
