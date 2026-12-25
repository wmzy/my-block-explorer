import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { setLocale } from '@/i18n/locale';
import { noOnChainCodeCaveat } from '@/components/ui/wrongRouteCopy';
import {
  proxyKindLabel,
  proxyTypeDisplayLabel,
  proxyViaLabel,
} from '@/views/Contract/resolveProxyImplementation';
import { ContractTabBar } from '@/views/Contract/ContractTabBar';
import { ManualVerifyPanel } from '@/views/Contract/ManualVerifyPanel';
import { SourcifyVerifyPanel } from '@/views/Contract/SourcifyVerifyPanel';
import type { ContractABI } from '@/views/Contract/types';

vi.mock('@/util/realTimeData', () => ({ createRpcClient: vi.fn() }));

const ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';

const abi: ContractABI = {
  abi: '[]',
  functions: [],
  events: [{ name: 'Transfer', inputs: [], signature: 'Transfer()' }],
  errors: [],
  verificationStatus: 'verified',
};

const renderTabs = () =>
  render(
    <ContractTabBar
      className="tabs"
      activeTab="source"
      setActiveTab={vi.fn()}
      isProxy={true}
      contractTarget="proxy"
      setContractTarget={vi.fn()}
      effectiveABI={abi}
      abiHasEvents={true}
      customAbiActive={true}
      customAbiShadowed={false}
      handleClearCustomAbi={vi.fn()}
    />,
  );

describe('i18n W4 core labels', () => {
  it('resolves no-on-chain-code caveat and proxy labels at call time', () => {
    expect(noOnChainCodeCaveat()).toContain('This address holds no on-chain code');
    expect(proxyTypeDisplayLabel('transparent')).toBe('EIP-1967 Transparent Proxy');
    expect(proxyKindLabel('eip1967')).toBe('EIP-1967 Proxy');
    expect(proxyViaLabel('bytecode')).toBe('runtime bytecode pattern');
    expect(proxyTypeDisplayLabel('custom-kind')).toBe('CUSTOM-KIND Proxy');

    setLocale('zh-CN');

    expect(noOnChainCodeCaveat()).toBe(
      '此地址没有链上代码——它是一个外部账户（EOA），或此链上未部署合约。',
    );
    expect(proxyTypeDisplayLabel('transparent')).toBe('EIP-1967 透明代理');
    expect(proxyTypeDisplayLabel('diamond')).toBe('Diamond（EIP-2535）代理');
    expect(proxyKindLabel('eip1967')).toBe('EIP-1967 代理');
    expect(proxyViaLabel('bytecode')).toBe('运行时字节码模式');
    expect(proxyTypeDisplayLabel('custom-kind')).toBe('CUSTOM-KIND 代理');
  });

  it('re-renders tab bar labels live when the locale switches', () => {
    renderTabs();

    expect(screen.getByRole('button', { name: 'Source Code' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Events (1)' })).toBeInTheDocument();
    expect(screen.getByText('View:')).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByRole('button', { name: '源代码' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '事件（1）' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '存储' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '交互' })).toBeInTheDocument();
    expect(screen.getByText('自定义 ABI')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '清除自定义 ABI' })).toBeInTheDocument();
    expect(screen.getByText('查看：')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '代理' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '实现合约' })).toBeInTheDocument();

    act(() => setLocale('en'));

    expect(screen.getByRole('button', { name: 'Source Code' })).toBeInTheDocument();
  });
});

describe('i18n W4 verification panels', () => {
  it('renders ManualVerifyPanel in Chinese and switches live', () => {
    render(
      <ManualVerifyPanel chainId={1} address={ADDRESS} marked={false} onChanged={vi.fn()} />,
    );

    expect(screen.getByLabelText('ABI (JSON array, required)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark as trusted locally' })).toBeInTheDocument();

    act(() => setLocale('zh-CN'));

    expect(screen.getByLabelText('ABI（JSON 数组，必填）')).toBeInTheDocument();
    expect(screen.getByLabelText('合约名称（可选）')).toBeInTheDocument();
    expect(screen.getByLabelText('源代码（可选）')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '标记为本地信任' })).toBeInTheDocument();
    expect(
      screen.getByText(
        (_content, element) =>
          element?.tagName === 'P' &&
          (element.textContent ?? '').includes('这是本地信任标注，并非密码学验证'),
      ),
    ).toBeInTheDocument();

    const abiInput = screen.getByLabelText('ABI（JSON 数组，必填）');
    fireEvent.change(abiInput, { target: { value: '{not json' } });
    expect(screen.getByText('JSON 无效——ABI 必须能解析为 JSON 数组。')).toBeInTheDocument();

    fireEvent.change(abiInput, {
      target: { value: '[{"type":"function","name":"get","inputs":[],"outputs":[]}]' },
    });
    expect(screen.getByText('ABI 可解析为非空 JSON 数组。')).toBeInTheDocument();

    act(() => setLocale('en'));

    expect(screen.getByLabelText('ABI (JSON array, required)')).toBeInTheDocument();
  });

  it('renders SourcifyVerifyPanel in Chinese and switches live', () => {
    render(<SourcifyVerifyPanel chainId={1} address={ADDRESS} onVerified={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Verify via Sourcify' })).toBeDisabled();

    act(() => setLocale('zh-CN'));

    expect(screen.getByLabelText('验证文件')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '通过 Sourcify 验证' })).toBeDisabled();
    expect(
      screen.getByText(/选择合约的 metadata\.json（来自构建产物）及其引用的 Solidity 源文件/),
    ).toBeInTheDocument();

    act(() => setLocale('en'));

    expect(screen.getByLabelText('Verification files')).toBeInTheDocument();
  });
});
