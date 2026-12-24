import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, View, createRoutes } from '@native-router/react';
import { getAddress } from 'viem';
import '@testing-library/jest-dom/vitest';

import DevPage from '@/views/Dev';
import * as devNode from '@/services/devNode';
import type { DevAccount, DevPoolResult, DevPoolTx, DevSnapshot } from '@/services/devNode';

vi.mock('@/components/TopNavigation', () => ({
  default: () => <div data-testid="top-navigation" />,
}));

vi.mock('@/services/devNode', () => ({
  DEV_MAX_MINE_BLOCKS: 100,
  probeDevNode: vi.fn(),
  clearDevNodeProbeCache: vi.fn(),
  fetchDevHead: vi.fn(),
  fetchDevAccounts: vi.fn(),
  readSnapshots: vi.fn(),
  impersonateAccount: vi.fn(),
  stopImpersonatingAccount: vi.fn(),
  setAccountBalance: vi.fn(),
  setAccountNonce: vi.fn(),
  setAccountCode: vi.fn(),
  setAccountStorage: vi.fn(),
  mineBlocks: vi.fn(),
  getAutomine: vi.fn(),
  setAutomine: vi.fn(),
  getIntervalMining: vi.fn(),
  setIntervalMining: vi.fn(),
  increaseTime: vi.fn(),
  setNextBlockTimestamp: vi.fn(),
  takeSnapshot: vi.fn(),
  revertSnapshot: vi.fn(),
  clearSnapshots: vi.fn(),
  fetchPendingPool: vi.fn(),
  dropTransaction: vi.fn(),
  replaceTransaction: vi.fn(),
  sendFromNodeAccount: vi.fn(),
  resetNode: vi.fn(),
}));

const probeDevNode = vi.mocked(devNode.probeDevNode);
const clearDevNodeProbeCache = vi.mocked(devNode.clearDevNodeProbeCache);
const fetchDevHead = vi.mocked(devNode.fetchDevHead);
const fetchDevAccounts = vi.mocked(devNode.fetchDevAccounts);
const readSnapshots = vi.mocked(devNode.readSnapshots);
const impersonateAccount = vi.mocked(devNode.impersonateAccount);
const stopImpersonatingAccount = vi.mocked(devNode.stopImpersonatingAccount);
const setAccountBalance = vi.mocked(devNode.setAccountBalance);
const setAccountNonce = vi.mocked(devNode.setAccountNonce);
const setAccountCode = vi.mocked(devNode.setAccountCode);
const setAccountStorage = vi.mocked(devNode.setAccountStorage);
const mineBlocks = vi.mocked(devNode.mineBlocks);
const getAutomine = vi.mocked(devNode.getAutomine);
const setAutomine = vi.mocked(devNode.setAutomine);
const getIntervalMining = vi.mocked(devNode.getIntervalMining);
const setIntervalMining = vi.mocked(devNode.setIntervalMining);
const increaseTime = vi.mocked(devNode.increaseTime);
const setNextBlockTimestamp = vi.mocked(devNode.setNextBlockTimestamp);
const takeSnapshot = vi.mocked(devNode.takeSnapshot);
const revertSnapshot = vi.mocked(devNode.revertSnapshot);
const fetchPendingPool = vi.mocked(devNode.fetchPendingPool);
const dropTransaction = vi.mocked(devNode.dropTransaction);
const replaceTransaction = vi.mocked(devNode.replaceTransaction);
const resetNode = vi.mocked(devNode.resetNode);

const ACCOUNT_A = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266';
const ACCOUNT_B = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8';
const ADDRESS_A = getAddress(ACCOUNT_A);
const ADDRESS_B = getAddress(ACCOUNT_B);
const STORAGE_ADDRESS = getAddress('0x00000000000000000000000000000000000000aa');

const ACCOUNTS: DevAccount[] = [
  {
    address: ADDRESS_A,
    balanceWei: 10000000000000000000000n,
    nonce: 0,
    codeSize: 0,
    impersonated: false,
  },
  { address: ADDRESS_B, balanceWei: 0n, nonce: 5, codeSize: 32, impersonated: true },
];

const POOL_TX: DevPoolTx = {
  hash: `0x${'ab'.repeat(32)}`,
  from: ADDRESS_A,
  to: ADDRESS_B,
  nonce: 7,
  valueWei: 1000000000000000000n,
  gas: 21000n,
  data: '0x',
  maxFeePerGas: 10000000000n,
  maxPriorityFeePerGas: 1000000000n,
  status: 'pending',
};

const SNAPSHOT: DevSnapshot = {
  id: '0x2',
  label: 'before-upgrade',
  createdAt: 1700000000000,
};

const routes = createRoutes([{ path: '/chain/:chainId/dev', component: () => DevPage }]);

const renderDev = async (chainId = 1) => {
  render(
    <MemoryRouter routes={routes} initialEntries={[`/chain/${chainId}/dev`]}>
      <View />
    </MemoryRouter>,
  );
  expect(await screen.findByText('Dev node console')).toBeInTheDocument();
  return screen.findByTestId('dev-page');
};

const openConsole = async () => {
  await renderDev();
  await screen.findByTestId('dev-node-card');
  await waitFor(() => expect(fetchPendingPool).toHaveBeenCalled());
};

const typeInto = (testId: string, value: string) => {
  fireEvent.change(screen.getByTestId(testId), { target: { value } });
};

beforeEach(() => {
  vi.clearAllMocks();
  probeDevNode.mockResolvedValue({
    status: 'dev',
    kind: 'anvil',
    clientVersion: 'anvil 1.2.3 (build 99)',
    chainId: 1,
  });
  fetchDevHead.mockResolvedValue(7);
  fetchDevAccounts.mockResolvedValue(ACCOUNTS);
  getAutomine.mockResolvedValue(true);
  getIntervalMining.mockResolvedValue(null);
  readSnapshots.mockReturnValue([]);
  fetchPendingPool.mockResolvedValue({ supported: true, transactions: [] });
});

describe('Dev node page', () => {
  it('explains that a non-dev RPC has no console and shows the client version verbatim', async () => {
    probeDevNode.mockResolvedValueOnce({
      status: 'not-dev',
      clientVersion: 'Geth/v1.14.0-stable/linux-amd64',
      chainId: 1,
    });

    await renderDev();

    const card = await screen.findByTestId('dev-not-dev-node');
    expect(card).toHaveTextContent(/not a local dev node/i);
    expect(screen.getByTestId('dev-client-version')).toHaveTextContent(
      'Geth/v1.14.0-stable/linux-amd64',
    );
    expect(card).toHaveTextContent(/Anvil/);
    expect(screen.queryByTestId('dev-node-card')).not.toBeInTheDocument();
    expect(fetchDevAccounts).not.toHaveBeenCalled();
  });

  it('re-checks after a not-dev probe once the cache is cleared', async () => {
    probeDevNode.mockResolvedValueOnce({ status: 'not-dev', clientVersion: null, chainId: 1 });

    await renderDev();
    expect(await screen.findByTestId('dev-not-dev-node')).toHaveTextContent('not reported');

    fireEvent.click(screen.getByTestId('dev-probe-retry'));

    await screen.findByTestId('dev-node-card');
    expect(clearDevNodeProbeCache).toHaveBeenCalledTimes(1);
    expect(probeDevNode).toHaveBeenCalledTimes(2);
  });

  it('shows a rejected probe with its exact message and retries on demand', async () => {
    probeDevNode.mockRejectedValueOnce(new Error('connect ECONNREFUSED 127.0.0.1:8545'));

    await renderDev();

    const card = await screen.findByTestId('dev-probe-error');
    expect(within(card).getByTestId('dev-probe-message')).toHaveTextContent(
      'connect ECONNREFUSED 127.0.0.1:8545',
    );
    expect(screen.queryByTestId('dev-node-card')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('dev-probe-retry'));

    await screen.findByTestId('dev-node-card');
    expect(clearDevNodeProbeCache).toHaveBeenCalledTimes(1);
    expect(probeDevNode).toHaveBeenCalledTimes(2);
  });

  it('shows an error probe status with its message', async () => {
    probeDevNode.mockResolvedValueOnce({
      status: 'error',
      message: 'probe timed out after 5000 ms',
      chainId: 1,
    });

    await renderDev();

    expect(await screen.findByTestId('dev-probe-message')).toHaveTextContent(
      'probe timed out after 5000 ms',
    );
  });

  it('loads head, accounts, mining facts and the pending pool for a dev node', async () => {
    await openConsole();

    expect(fetchDevHead).toHaveBeenCalledWith(1);
    expect(fetchDevAccounts).toHaveBeenCalledWith(1);
    expect(getAutomine).toHaveBeenCalledWith(1, 'anvil');
    expect(getIntervalMining).toHaveBeenCalledWith(1, 'anvil');
    expect(fetchPendingPool).toHaveBeenCalledWith(1);

    expect(screen.getByTestId('dev-client-version')).toHaveTextContent('anvil 1.2.3 (build 99)');
    await waitFor(() => expect(screen.getByTestId('dev-head')).toHaveTextContent('#7'));
    expect(screen.getByTestId('dev-automine-state')).toHaveTextContent('enabled');
    expect(screen.getByTestId('dev-interval-state')).toHaveTextContent(
      'unknown — node does not report it',
    );

    const rows = await screen.findAllByTestId('dev-account-row');
    expect(rows).toHaveLength(2);

    const rowA = rows[0];
    expect(rowA).toHaveTextContent(ADDRESS_A);
    expect(rowA).toHaveTextContent('10000 ETH');
    expect(within(rowA).getByTitle('10000000000000000000000 wei')).toBeInTheDocument();
    expect(rowA).toHaveTextContent('nonce 0');
    expect(rowA).toHaveTextContent('no code');
    expect(within(rowA).queryByTestId('dev-stop-impersonate')).not.toBeInTheDocument();

    const rowB = rows[1];
    expect(rowB).toHaveTextContent(ADDRESS_B);
    expect(rowB).toHaveTextContent('0 ETH');
    expect(rowB).toHaveTextContent('nonce 5');
    expect(rowB).toHaveTextContent('code 32 bytes');
    expect(rowB).toHaveTextContent('impersonated');
    expect(within(rowB).getByTestId('dev-stop-impersonate')).toBeInTheDocument();
  });

  it('toggles automine and refreshes the node facts', async () => {
    await openConsole();

    const toggle = await screen.findByTestId('dev-automine-toggle');
    expect(toggle).toHaveTextContent('Disable automine');
    fireEvent.click(toggle);

    await waitFor(() => expect(setAutomine).toHaveBeenCalledWith(1, 'anvil', false));
    expect(await screen.findByTestId('dev-node-result')).toHaveTextContent('Automine disabled');
    await waitFor(() => expect(fetchDevHead).toHaveBeenCalledTimes(2));
  });

  it('offers to enable automine when the node does not report it', async () => {
    getAutomine.mockResolvedValue(null);
    await openConsole();

    expect(screen.getByTestId('dev-automine-state')).toHaveTextContent(
      'unknown — node does not report it',
    );
    const toggle = screen.getByTestId('dev-automine-toggle');
    expect(toggle).toHaveTextContent('Enable automine');
    fireEvent.click(toggle);

    await waitFor(() => expect(setAutomine).toHaveBeenCalledWith(1, 'anvil', true));
  });

  it('mines the requested number of blocks and validates the count', async () => {
    await openConsole();

    typeInto('dev-mine-count', '0');
    fireEvent.click(screen.getByTestId('dev-mine-button'));
    expect(await screen.findByTestId('dev-form-error')).toHaveTextContent(
      'Block count must be at least 1',
    );
    expect(mineBlocks).not.toHaveBeenCalled();

    typeInto('dev-mine-count', '3');
    fireEvent.click(screen.getByTestId('dev-mine-button'));

    await waitFor(() => expect(mineBlocks).toHaveBeenCalledWith(1, 'anvil', 3));
    expect(await screen.findByTestId('dev-node-result')).toHaveTextContent('Mined 3 blocks');
    await waitFor(() => expect(fetchDevHead).toHaveBeenCalledTimes(2));
  });

  it('sets and stops interval mining', async () => {
    await openConsole();

    typeInto('dev-interval-ms', '250');
    fireEvent.click(screen.getByTestId('dev-set-interval'));

    await waitFor(() => expect(setIntervalMining).toHaveBeenCalledWith(1, 'anvil', 250));
    expect(await screen.findByTestId('dev-node-result')).toHaveTextContent(
      'Interval mining set to every 250 ms',
    );

    fireEvent.click(screen.getByTestId('dev-stop-interval'));
    await waitFor(() => expect(setIntervalMining).toHaveBeenCalledWith(1, 'anvil', null));
    expect(await screen.findByTestId('dev-node-result')).toHaveTextContent(
      'Interval mining turned off',
    );
  });

  it('moves time forward and reports the value the node returned', async () => {
    increaseTime.mockResolvedValue(1700003600);
    await openConsole();

    typeInto('dev-increase-seconds', '3600');
    fireEvent.click(screen.getByTestId('dev-increase-time'));

    await waitFor(() => expect(increaseTime).toHaveBeenCalledWith(1, 3600));
    expect(await screen.findByTestId('dev-node-result')).toHaveTextContent(
      'Time moved forward by 3600 s — the node returned 1700003600',
    );
  });

  it('sets the next block timestamp from unix seconds', async () => {
    await openConsole();

    typeInto('dev-next-timestamp', '1700000100');
    fireEvent.click(screen.getByTestId('dev-set-next-timestamp'));

    await waitFor(() => expect(setNextBlockTimestamp).toHaveBeenCalledWith(1, 1700000100));
    expect(await screen.findByTestId('dev-node-result')).toHaveTextContent(
      'Next block timestamp set to 1700000100 (unix seconds)',
    );
  });

  it('surfaces the exact error message when a node action is rejected', async () => {
    setAutomine.mockRejectedValueOnce(new Error('anvil: forbidden (code -32000)'));
    await openConsole();

    fireEvent.click(await screen.findByTestId('dev-automine-toggle'));

    expect(await screen.findByTestId('dev-action-error')).toHaveTextContent(
      'anvil: forbidden (code -32000)',
    );
    expect(screen.queryByTestId('dev-node-result')).not.toBeInTheDocument();
    expect(fetchDevHead).toHaveBeenCalledTimes(1);
  });

  it('impersonates a checksummed address and refreshes the account list', async () => {
    await openConsole();

    typeInto('dev-impersonate-input', '0x123');
    fireEvent.click(screen.getByTestId('dev-impersonate-button'));
    expect(await screen.findByTestId('dev-form-error')).toHaveTextContent('Not an address');
    expect(impersonateAccount).not.toHaveBeenCalled();

    typeInto('dev-impersonate-input', ACCOUNT_B);
    fireEvent.click(screen.getByTestId('dev-impersonate-button'));

    await waitFor(() => expect(impersonateAccount).toHaveBeenCalledWith(1, 'anvil', ADDRESS_B));
    expect(await screen.findByTestId('dev-accounts-result')).toHaveTextContent(
      `Now impersonating ${ADDRESS_B}`,
    );
    await waitFor(() => expect(fetchDevAccounts).toHaveBeenCalledTimes(2));
  });

  it('stops impersonating from the impersonated account row', async () => {
    await openConsole();

    const rows = await screen.findAllByTestId('dev-account-row');
    fireEvent.click(within(rows[1]).getByTestId('dev-stop-impersonate'));

    await waitFor(() =>
      expect(stopImpersonatingAccount).toHaveBeenCalledWith(1, 'anvil', ADDRESS_B),
    );
    expect(await screen.findByTestId('dev-accounts-result')).toHaveTextContent(
      `Stopped impersonating ${ADDRESS_B}`,
    );
  });

  it('sets an account balance from native units parsed to wei', async () => {
    await openConsole();

    typeInto('dev-balance-address', ADDRESS_A);
    typeInto('dev-balance-amount', '1.5');
    fireEvent.click(screen.getByTestId('dev-set-balance'));

    await waitFor(() =>
      expect(setAccountBalance).toHaveBeenCalledWith(1, 'anvil', ADDRESS_A, 1500000000000000000n),
    );
    expect(await screen.findByTestId('dev-accounts-result')).toHaveTextContent('1.5 ETH');
    await waitFor(() => expect(fetchDevAccounts).toHaveBeenCalledTimes(2));
  });

  it('rejects an unparseable balance amount before calling the node', async () => {
    await openConsole();

    typeInto('dev-balance-address', ADDRESS_A);
    typeInto('dev-balance-amount', 'one');
    fireEvent.click(screen.getByTestId('dev-set-balance'));

    expect(await screen.findByTestId('dev-form-error')).toHaveTextContent('Invalid amount');
    expect(setAccountBalance).not.toHaveBeenCalled();
  });

  it('sets nonce, code and storage through the dev node service', async () => {
    await openConsole();

    typeInto('dev-nonce-address', ADDRESS_A);
    typeInto('dev-nonce-value', '42');
    fireEvent.click(screen.getByTestId('dev-set-nonce'));
    await waitFor(() => expect(setAccountNonce).toHaveBeenCalledWith(1, 'anvil', ADDRESS_A, 42));
    await screen.findByTestId('dev-accounts-result');

    typeInto('dev-code-address', ADDRESS_A);
    typeInto('dev-code-value', '0x6080');
    fireEvent.click(screen.getByTestId('dev-set-code'));
    await waitFor(() =>
      expect(setAccountCode).toHaveBeenCalledWith(1, 'anvil', ADDRESS_A, '0x6080'),
    );

    typeInto('dev-storage-address', STORAGE_ADDRESS);
    typeInto('dev-storage-slot', '0x1');
    typeInto('dev-storage-value', '0xff');
    fireEvent.click(screen.getByTestId('dev-set-storage'));

    await waitFor(() =>
      expect(setAccountStorage).toHaveBeenCalledWith(
        1,
        'anvil',
        STORAGE_ADDRESS,
        `0x${'0'.repeat(63)}1`,
        `0x${'0'.repeat(62)}ff`,
      ),
    );
  });

  it('reloads head, accounts and the pool from the refresh button', async () => {
    await openConsole();
    await waitFor(() => expect(fetchDevHead).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByTestId('dev-refresh'));

    await waitFor(() => expect(fetchDevHead).toHaveBeenCalledTimes(2));
    expect(fetchDevAccounts).toHaveBeenCalledTimes(2);
    expect(fetchPendingPool).toHaveBeenCalledTimes(2);
  });

  it('takes a snapshot, lists the browser record and reverts only after confirming', async () => {
    takeSnapshot.mockResolvedValue(SNAPSHOT);
    await openConsole();
    expect(screen.getByTestId('dev-snapshots-card')).toHaveTextContent(/THIS BROWSER only/);

    readSnapshots.mockReturnValue([SNAPSHOT]);
    typeInto('dev-snapshot-label', 'before-upgrade');
    fireEvent.click(screen.getByTestId('dev-take-snapshot'));

    await waitFor(() => expect(takeSnapshot).toHaveBeenCalledWith(1, 'before-upgrade'));
    const row = await screen.findByTestId('dev-snapshot-row');
    expect(row).toHaveTextContent('before-upgrade');
    expect(row).toHaveTextContent('0x2');

    fireEvent.click(within(row).getByTestId('dev-revert-snapshot'));
    const confirmButton = await screen.findByTestId('dev-confirm-dialog-action');
    expect(revertSnapshot).not.toHaveBeenCalled();
    expect(screen.getByTestId('dialog-title')).toHaveTextContent('Revert snapshot');

    const readsBeforeRevert = readSnapshots.mock.calls.length;
    const headsBeforeRevert = fetchDevHead.mock.calls.length;
    fireEvent.click(confirmButton);

    await waitFor(() => expect(revertSnapshot).toHaveBeenCalledWith(1, '0x2'));
    await waitFor(() => expect(readSnapshots.mock.calls.length).toBeGreaterThan(readsBeforeRevert));
    await waitFor(() => expect(fetchDevHead.mock.calls.length).toBeGreaterThan(headsBeforeRevert));
    expect(await screen.findByTestId('dev-snapshot-result')).toHaveTextContent(
      'Reverted the node to snapshot “before-upgrade”',
    );
  });

  it('lists the pending pool, requires confirmation to drop a transaction and shows the result', async () => {
    const supported: DevPoolResult = { supported: true, transactions: [POOL_TX] };
    fetchPendingPool.mockResolvedValue(supported);
    dropTransaction.mockImplementation(async () => {
      fetchPendingPool.mockResolvedValue({ supported: true, transactions: [] });
    });

    await openConsole();
    const row = await screen.findByTestId('dev-pool-row');
    expect(row).toHaveTextContent('nonce 7');
    expect(row).toHaveTextContent('1 ETH');
    expect(row).toHaveTextContent('pending');

    fireEvent.click(within(row).getByTestId('dev-drop-tx'));
    const confirmButton = await screen.findByTestId('dev-confirm-dialog-action');
    expect(dropTransaction).not.toHaveBeenCalled();
    fireEvent.click(confirmButton);

    await waitFor(() => expect(dropTransaction).toHaveBeenCalledWith(1, 'anvil', POOL_TX.hash));
    expect(await screen.findByTestId('dev-pool-result')).toHaveTextContent('from the pool');
    await waitFor(() => expect(fetchPendingPool).toHaveBeenCalledTimes(2));
  });

  it('prefills bumped replacement fees and sends the replacement', async () => {
    fetchPendingPool.mockResolvedValue({ supported: true, transactions: [POOL_TX] });
    replaceTransaction.mockResolvedValue(`0x${'cd'.repeat(32)}`);

    await openConsole();
    const row = await screen.findByTestId('dev-pool-row');
    fireEvent.click(within(row).getByTestId('dev-replace-tx'));

    const nonce = screen.getByTestId('dev-replace-nonce');
    expect(nonce).toHaveValue('7');
    expect(nonce).toHaveAttribute('readonly');
    expect(screen.getByTestId('dev-replace-max-fee')).toHaveValue('12000000000');
    expect(screen.getByTestId('dev-replace-max-priority')).toHaveValue('1200000000');

    typeInto('dev-replace-max-fee', '15000000000');
    fireEvent.click(screen.getByTestId('dev-replace-submit'));

    await waitFor(() =>
      expect(replaceTransaction).toHaveBeenCalledWith(1, 'anvil', {
        from: ADDRESS_A,
        to: ADDRESS_B,
        data: '0x',
        valueWei: 1000000000000000000n,
        gas: 21000n,
        nonce: 7,
        maxFeePerGas: 15000000000n,
        maxPriorityFeePerGas: 1200000000n,
      }),
    );
    expect(await screen.findByTestId('dev-pool-result')).toHaveTextContent('Replacement for');
  });

  it('shows verbatim why the pool is unsupported and still drops by hash after confirming', async () => {
    fetchPendingPool.mockResolvedValue({
      supported: false,
      transactions: [],
      reason: 'hardhat does not expose txpool_content',
    });
    const hash = `0x${'ef'.repeat(32)}`;

    await openConsole();

    expect(await screen.findByTestId('dev-pool-unsupported')).toHaveTextContent(
      'hardhat does not expose txpool_content',
    );
    expect(screen.queryByTestId('dev-pool-row')).not.toBeInTheDocument();

    typeInto('dev-drop-hash', '0x1234');
    fireEvent.click(screen.getByTestId('dev-drop-hash-button'));
    expect(await screen.findByTestId('dev-form-error')).toHaveTextContent('Not a transaction hash');
    expect(dropTransaction).not.toHaveBeenCalled();

    typeInto('dev-drop-hash', hash);
    fireEvent.click(screen.getByTestId('dev-drop-hash-button'));
    fireEvent.click(await screen.findByTestId('dev-confirm-dialog-action'));

    await waitFor(() => expect(dropTransaction).toHaveBeenCalledWith(1, 'anvil', hash));
  });

  it('requires confirmation to reset, passes the fork URL and shows cleared cache counts', async () => {
    resetNode.mockResolvedValue({
      newHead: 0,
      cleared: { contractSources: 3, storageLayouts: 2, blocks: 12, transactions: 8 },
      clearError: null,
    });

    await openConsole();

    typeInto('dev-reset-fork-url', 'https://mainnet.example/rpc');
    fireEvent.click(screen.getByTestId('dev-reset-button'));
    const confirmButton = await screen.findByTestId('dev-confirm-dialog-action');
    expect(resetNode).not.toHaveBeenCalled();
    expect(screen.getByTestId('dialog')).toHaveTextContent('https://mainnet.example/rpc');
    fireEvent.click(confirmButton);

    await waitFor(() =>
      expect(resetNode).toHaveBeenCalledWith(1, 'anvil', 'https://mainnet.example/rpc'),
    );
    const result = await screen.findByTestId('dev-reset-result');
    expect(result).toHaveTextContent('head is now #0');
    expect(result).toHaveTextContent('3 contract source(s)');
    expect(result).toHaveTextContent('2 storage layout(s)');
    expect(result).toHaveTextContent('12 cached block(s)');
    expect(result).toHaveTextContent('8 cached transaction(s)');
    expect(screen.queryByTestId('dev-reset-warning')).not.toBeInTheDocument();
  });

  it('resets to genesis when no fork URL is given and warns when the cache clear failed', async () => {
    resetNode.mockResolvedValue({
      newHead: 0,
      cleared: null,
      clearError: 'database is locked',
    });

    await openConsole();

    fireEvent.click(screen.getByTestId('dev-reset-button'));
    fireEvent.click(await screen.findByTestId('dev-confirm-dialog-action'));

    await waitFor(() => expect(resetNode).toHaveBeenCalledWith(1, 'anvil', undefined));
    expect(await screen.findByTestId('dev-reset-warning')).toHaveTextContent(
      'clearing this explorer',
    );
    expect(screen.getByTestId('dev-reset-warning')).toHaveTextContent('database is locked');
  });

  it('rejects a malformed fork URL before opening the confirmation', async () => {
    await openConsole();

    typeInto('dev-reset-fork-url', 'ftp://not-rpc');
    fireEvent.click(screen.getByTestId('dev-reset-button'));

    expect(await screen.findByTestId('dev-form-error')).toHaveTextContent(
      'The fork URL must use http, https, ws or wss',
    );
    expect(screen.queryByTestId('dev-confirm-dialog-action')).not.toBeInTheDocument();
    expect(resetNode).not.toHaveBeenCalled();
  });

  it('reports data slices that failed to load instead of pretending they are empty', async () => {
    fetchDevHead.mockRejectedValue(new Error('eth_blockNumber failed'));

    await openConsole();

    const banner = await screen.findByTestId('dev-load-error');
    expect(banner).toHaveTextContent('head: eth_blockNumber failed');
    expect(screen.getByTestId('dev-head')).toHaveTextContent('not loaded');
  });
});
