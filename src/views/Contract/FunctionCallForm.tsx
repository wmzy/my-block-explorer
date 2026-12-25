import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { css, cx } from '@linaria/core';
import { numberToHex, parseEther, type Abi, type StateOverride as ViemStateOverride } from 'viem';
import { getChainInfo, getChainName, getChainSymbol, getDefaultRpcUrl } from '@/config/chains';
import { Collapsible } from '@/components/ui/Collapsible';
import { CopyableHash } from '@/components/ui/CopyableHash';
import { getFunctionSelector } from '@/util/functionSelector';
import { buildCastCommand } from '@/util/castCommand';
import { buildViemScript } from '@/util/viemScript';
import { useCopyFeedback } from '@/util/useCopyFeedback';
import { formatResultWithLinks } from '@/components/ui/addressTypeDetection';
import { functionSignature, type EnhancedContractFunction } from '@/util/contractAbi';
import {
  ensureWalletChain,
  isUserRejected,
  providerErrorMessage,
  requestAccounts,
  sendWalletTransaction,
  walletChainId,
  type EIP1193Provider,
} from '@/util/wallet';
import {
  describeRevertedCall,
  parseFunctionArgs,
  sameNameInputCounts,
  ADDRESS_PATTERN,
} from '@/util/paramParsing';
import { parseStateOverrideInput, toViemStateOverride } from './stateOverrideInput';
import { argsKey } from './types';
import { noticeBoxError, noticeBoxOk, noticeBoxWarn } from './styles';
import { sendFromNodeAccount, type DevNodeKind } from '@/services/devNode';
import { errorMessage } from '@/util/errorHandler';
import { formatAddress } from '@/util/format';
import { t, useLocale } from '@/i18n';

const functionNameReadStyles = css`
  font-weight: 600;
  margin-bottom: 12px;
  color: var(--haze-color-primary);
`;

const functionNameWriteStyles = css`
  font-weight: 600;
  margin-bottom: 12px;
  color: var(--haze-color-warning-hover);
`;

const mutabilityStyles = css`
  font-size: 12px;
  font-weight: normal;
  margin-left: 8px;
  color: var(--haze-color-text-muted);
`;

const inputGroupStyles = css`
  margin-bottom: 12px;
`;

const labelStyles = css`
  display: block;
  font-size: 14px;
  font-weight: 500;
  margin-bottom: 4px;
  color: var(--haze-color-text);
`;

const inputStyles = css`
  width: 100%;
  padding: 8px 12px;
  border: 1px solid var(--haze-color-border);
  border-radius: 4px;
  font-family: monospace;
  font-size: 13px;
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
`;

const fieldErrorStyles = css`
  margin-top: 4px;
  font-size: 12px;
  color: var(--haze-color-danger);
`;

const stateOverrideTextareaStyles = css`
  display: block;
  width: 100%;
  min-height: 72px;
  padding: 8px 12px;
  border: 1px solid var(--haze-color-border);
  border-radius: 4px;
  font-family: monospace;
  font-size: 12px;
  line-height: 1.5;
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  resize: vertical;
`;

const stateOverrideNoteStyles = css`
  margin-top: 6px;
  font-size: 12px;
  color: var(--haze-color-text-muted);
`;

const weiHintStyles = css`
  margin-top: 4px;
  font-family: monospace;
  font-size: 11px;
  color: var(--haze-color-text-muted);
  word-break: break-all;
`;

const buttonReadStyles = css`
  background: var(--haze-color-primary);
  color: var(--haze-color-text-inverse);
  border: none;
  padding: 8px 16px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  font-weight: 500;

  &:hover:not(:disabled) {
    background: var(--haze-color-primary-hover);
  }

  &:disabled {
    background: var(--haze-color-bg-muted);
    color: var(--haze-color-text-muted);
    cursor: not-allowed;
  }
`;

const buttonWriteStyles = css`
  background: var(--haze-color-warning);
  color: var(--haze-color-text-inverse);
  border: none;
  padding: 8px 16px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  font-weight: 500;

  &:hover:not(:disabled) {
    background: var(--haze-color-warning-hover);
  }

  &:disabled {
    background: var(--haze-color-bg-muted);
    color: var(--haze-color-text-muted);
    cursor: not-allowed;
  }
`;

const formFooterStyles = css`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

const copyButtonStyles = css`
  background: var(--haze-color-bg);
  color: var(--haze-color-primary);
  border: 1px solid var(--haze-color-primary);
  padding: 7px 14px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;

  &:hover:not(:disabled) {
    background: var(--haze-color-primary-subtle);
  }

  &:disabled {
    color: var(--haze-color-text-muted);
    border-color: var(--haze-color-border);
    background: var(--haze-color-bg-muted);
    cursor: not-allowed;
  }
`;

const buttonSendStyles = css`
  background: var(--haze-color-success);
  color: var(--haze-color-text-inverse);
  border: none;
  padding: 8px 16px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
  font-weight: 500;

  &:hover:not(:disabled) {
    background: var(--haze-color-success-hover);
  }

  &:disabled {
    background: var(--haze-color-bg-muted);
    color: var(--haze-color-text-muted);
    cursor: not-allowed;
  }
`;

const walletNoteStyles = css`
  margin-top: 6px;
  font-size: 12px;
  color: var(--haze-color-text-muted);
`;

const devSelectStyles = css`
  max-width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--haze-color-border);
  border-radius: 4px;
  font-family: monospace;
  font-size: 13px;
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
`;

const walletQuietStyles = css`
  margin-top: 8px;
  font-size: 13px;
  color: var(--haze-color-text-muted);
`;

const resultSuccessStyles = css`
  margin-top: 12px;
`;

const resultTitleStyles = css`
  font-size: 14px;
  font-weight: 600;
  color: var(--haze-color-success);
  margin-bottom: 8px;
`;

const simulatedTagStyles = css`
  display: inline-block;
  margin-left: 8px;
  padding: 1px 8px;
  border-radius: 3px;
  font-size: 11px;
  font-weight: 500;
  background: var(--haze-color-warning-subtle);
  color: var(--haze-color-warning);
`;

const resultContentStyles = css`
  font-family: monospace;
  font-size: 12px;
  color: var(--haze-color-success);
  margin: 0;
  white-space: pre-wrap;
  word-break: break-all;
`;

const functionErrorStyles = css`
  margin-top: 12px;
`;

const functionErrorTitleStyles = css`
  font-size: 14px;
  font-weight: 600;
  color: var(--haze-color-danger);
  margin-bottom: 8px;
`;

const functionErrorContentStyles = css`
  font-size: 13px;
  color: var(--haze-color-danger);
  overflow-wrap: anywhere;
`;

const selectorStyles = css`
  font-family: monospace;
  font-size: 11px;
  padding: 2px 6px;
  background: var(--haze-color-primary-subtle);
  border-radius: 4px;
  color: var(--haze-color-primary);
`;

const selectorReadStyles = css`
  background: var(--haze-color-success-subtle);
  color: var(--haze-color-success);
`;

const selectorWriteStyles = css`
  background: var(--haze-color-warning-subtle);
  color: var(--haze-color-warning);
`;

const guessedChipStyles = css`
  background: var(--haze-color-warning-subtle);
  color: var(--haze-color-warning);
  border: 1px solid color-mix(in srgb, var(--haze-color-warning) 25%, transparent);
`;

const guessedWriteWarningStyles = css`
  margin-bottom: 12px;
  font-size: 12px;
  line-height: 1.4;
`;

const badgeRowStyles = css`
  display: flex;
  gap: 4px;
`;

type WalletSendState =
  | { phase: 'idle' }
  | { phase: 'sending' }
  | { phase: 'sent'; txHash: string }
  | { phase: 'rejected' }
  | { phase: 'error'; message: string };

type DevSendState =
  | { phase: 'idle' }
  | { phase: 'sending' }
  | { phase: 'sent'; txHash: string }
  | { phase: 'error'; message: string };

export function FunctionCallForm({
  func,
  onCall,
  results,
  errors,
  loadingStates,
  chainId,
  blockNumber,
  contractAddress,
  walletProvider = null,
  abi,
  initialArgs,
  defaultExpanded = false,
  devNodeKind = null,
  devAccounts,
}: {
  func: EnhancedContractFunction;
  onCall: (
    func: EnhancedContractFunction,
    args: unknown[],
    rawArgs: string[],
    value?: string,
    from?: string,
    stateOverride?: ViemStateOverride,
  ) => void;
  results: Record<string, unknown>;
  errors: Record<string, string>;
  loadingStates: Record<string, boolean>;
  chainId: number;
  blockNumber: string;
  contractAddress?: string;
  walletProvider?: EIP1193Provider | null;
  abi?: Abi;
  initialArgs?: readonly string[];
  defaultExpanded?: boolean;
  devNodeKind?: DevNodeKind | null;
  devAccounts?: readonly string[];
}) {
  useLocale();
  const [args, setArgs] = useState<string[]>(() =>
    func.inputs.map((_, index) => initialArgs?.[index] ?? ''),
  );
  const [argErrors, setArgErrors] = useState<string[]>(func.inputs.map(() => ''));
  const [value, setValue] = useState('');
  const [valueError, setValueError] = useState('');
  const [from, setFrom] = useState('');
  const [fromError, setFromError] = useState('');
  const [stateOverrideText, setStateOverrideText] = useState('');
  const [stateOverrideErrors, setStateOverrideErrors] = useState<string[]>([]);

  const initialArgsKey = initialArgs === undefined ? '' : initialArgs.join('\u0000');
  useEffect(() => {
    if (initialArgsKey === '') return;
    setArgs(prev => {
      const next = func.inputs.map((_, index) => initialArgs?.[index] ?? '');
      return next.length === prev.length && next.every((entry, index) => entry === prev[index])
        ? prev
        : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-prefill only when the prefill payload changes
  }, [initialArgsKey]);

  const selector = getFunctionSelector(func);
  const selectorDisplay = selector ?? '';

  const nativeSymbol = getChainSymbol(chainId);

  const isPayable = func.interactionType === 'write' && func.stateMutability === 'payable';

  const overloadInputCounts = useMemo(() => {
    const counts = sameNameInputCounts(abi, func.name);
    return counts.includes(func.inputs.length) ? counts : [...counts, func.inputs.length];
  }, [abi, func.name, func.inputs.length]);

  const valueWei = (() => {
    const trimmed = value.trim();
    if (trimmed === '') return '';
    try {
      return parseEther(trimmed).toString();
    } catch {
      return '';
    }
  })();

  const encodedCall =
    contractAddress === undefined
      ? { ok: false as const, reason: t('contractInteract.form.contractAddressUnavailable') }
      : isPayable && value.trim() !== '' && valueWei === ''
        ? {
            ok: false as const,
            reason: t('contractInteract.form.invalidNativeAmount', { symbol: nativeSymbol }),
          }
        : buildCastCommand({
            func,
            rawArgs: args,
            contractAddress,
            rpcUrl: getDefaultRpcUrl(chainId),
            valueWei: isPayable && valueWei !== '' ? valueWei : undefined,
            overloadInputCounts,
          });

  const castCommand =
    encodedCall.ok && getDefaultRpcUrl(chainId) === ''
      ? { ok: false as const, reason: t('contractInteract.form.noDefaultRpc') }
      : encodedCall;

  const abiErrors = (abi ?? []).filter(entry => entry.type === 'error');
  const chainInfo = getChainInfo(chainId);
  const viemScript =
    contractAddress === undefined
      ? { ok: false as const, reason: t('contractInteract.form.contractAddressUnavailable') }
      : !encodedCall.ok
          ? encodedCall
          : buildViemScript({
              func,
              rawArgs: args,
              contractAddress,
              rpcUrl: getDefaultRpcUrl(chainId),
              valueWei: isPayable && valueWei !== '' ? valueWei : undefined,
              overloadInputCounts,
              chain: {
                id: chainId,
                name: getChainName(chainId),
                nativeSymbol,
                rpcUrls: chainInfo?.rpcUrls.default.http ?? [],
              },
              errors: abiErrors,
            });

  const { copy, stateFor } = useCopyFeedback();

  const handleCopy = (which: 'cast' | 'calldata' | 'viem', text: string) => void copy(text, which);

  const copyLabel = (which: 'cast' | 'calldata' | 'viem', idle: string) => {
    const outcome = stateFor(which);
    return outcome === 'ok'
      ? t('common.copied')
      : outcome === 'fail'
        ? t('common.copyFailed')
        : idle;
  };

  const [walletSend, setWalletSend] = useState<WalletSendState>({ phase: 'idle' });
  const [walletSwitchNote, setWalletSwitchNote] = useState<string | null>(null);

  const showsWalletSend = func.interactionType === 'write' && walletProvider !== null;

  const [devSendAccount, setDevSendAccount] = useState('');
  const [devSend, setDevSend] = useState<DevSendState>({ phase: 'idle' });
  const devSendAccounts = devAccounts ?? [];
  const showsDevSend =
    func.interactionType === 'write' && devNodeKind !== null && devSendAccounts.length > 0;
  const devSendFrom = devSendAccounts.includes(devSendAccount)
    ? devSendAccount
    : (devSendAccounts[0] ?? '');

  const handleSendWithWallet = async (): Promise<void> => {
    const calldata = encodedCall.ok ? encodedCall.calldata : null;
    if (walletProvider === null || contractAddress === undefined || calldata === null) return;

    setWalletSwitchNote(null);
    setWalletSend({ phase: 'sending' });
    try {
      const activeChain = await walletChainId(walletProvider);
      if (activeChain !== null && activeChain !== chainId) {
        const outcome = await ensureWalletChain(walletProvider, getChainInfo(chainId));
        if (outcome === 'rejected') {
          setWalletSwitchNote(
            t('contractInteract.wallet.rejectedStayed', {
              chain: getChainName(activeChain),
            }),
          );
          setWalletSend({ phase: 'idle' });
          return;
        }
        if (outcome === 'unknown_chain') {
          setWalletSwitchNote(t('contractInteract.wallet.unknownChain', { chainId }));
          setWalletSend({ phase: 'idle' });
          return;
        }
        if (outcome === 'switched') {
          setWalletSwitchNote(
            t('contractInteract.wallet.switched', { chain: getChainName(chainId) }),
          );
        }
      }

      const accounts = await requestAccounts(walletProvider);
      if (accounts.length === 0) {
        setWalletSend({ phase: 'error', message: t('contractInteract.wallet.noAccounts') });
        return;
      }

      const tx = {
        from: accounts[0],
        to: contractAddress,
        data: calldata,
        ...(isPayable && valueWei !== '' ? { value: numberToHex(BigInt(valueWei)) } : {}),
      };
      const txHash = await sendWalletTransaction(walletProvider, tx);
      setWalletSend({ phase: 'sent', txHash });
    } catch (error) {
      if (isUserRejected(error)) {
        setWalletSend({ phase: 'rejected' });
        return;
      }
      const reverted = describeRevertedCall(error, abi);
      setWalletSend({ phase: 'error', message: reverted ?? providerErrorMessage(error) });
    }
  };

  const handleSendViaNode = async (): Promise<void> => {
    const calldata = encodedCall.ok ? encodedCall.calldata : null;
    if (devNodeKind === null || contractAddress === undefined || calldata === null) return;
    if (devSendFrom === '') return;

    setDevSend({ phase: 'sending' });
    try {
      const txHash = await sendFromNodeAccount(chainId, {
        from: devSendFrom as `0x${string}`,
        to: contractAddress,
        data: calldata,
        ...(isPayable && valueWei !== '' ? { valueWei: BigInt(valueWei) } : {}),
      });
      setDevSend({ phase: 'sent', txHash });
    } catch (error) {
      setDevSend({
        phase: 'error',
        message: errorMessage(error, t('contractInteract.unknownError')),
      });
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();

    const { values, fieldErrors, isValid } = parseFunctionArgs(
      func.inputs,
      args,
      overloadInputCounts,
    );
    setArgErrors(fieldErrors);

    let newValueError = '';
    let wei: string | undefined;
    if (isPayable && value.trim() !== '') {
      try {
        wei = parseEther(value.trim()).toString();
      } catch {
        newValueError = t('contractInteract.form.invalidNativeAmount', { symbol: nativeSymbol });
      }
    }
    setValueError(newValueError);

    const fromTrimmed = from.trim();
    let newFromError = '';
    if (fromTrimmed !== '' && !ADDRESS_PATTERN.test(fromTrimmed)) {
      newFromError = t('contractInteract.form.invalidAddress');
    }
    setFromError(newFromError);

    const stateOverride = parseStateOverrideInput(stateOverrideText);
    setStateOverrideErrors(stateOverride.ok ? [] : stateOverride.errors);

    if (!isValid || newValueError !== '' || newFromError !== '' || !stateOverride.ok) {
      return;
    }

    onCall(
      func,
      values,
      args,
      wei,
      fromTrimmed || undefined,
      stateOverride.value === undefined ? undefined : toViemStateOverride(stateOverride.value),
    );
  };

  const getResultKey = () => {
    if (func.interactionType === 'read') {
      return `${functionSignature(func)}-${argsKey(args)}-${blockNumber.trim() || 'latest'}`;
    } else {
      return `${functionSignature(func)}-${argsKey(args)}-${valueWei}-${from.trim()}`;
    }
  };

  const resultKey = getResultKey();
  const result = results[resultKey];
  const error = errors[resultKey];
  const isLoading = loadingStates[resultKey];

  const headerTitle = (
    <span
      className={func.interactionType === 'read' ? functionNameReadStyles : functionNameWriteStyles}
    >
      {func.name}
      <span className={mutabilityStyles}>{func.stateMutability}</span>
    </span>
  );

  const badge = (
    <span className={badgeRowStyles}>
      {selectorDisplay && <span className={selectorStyles}>{selectorDisplay}</span>}
      <span
        className={cx(
          selectorStyles,
          func.interactionType === 'read' ? selectorReadStyles : selectorWriteStyles,
        )}
      >
        {func.interactionType}
      </span>
      <span className={selectorStyles}>{func.source}</span>
      {func.guessed && (
        <span className={cx(selectorStyles, guessedChipStyles)} data-testid="guessed-chip">
          {t('contractInteract.form.guessedChip')}
        </span>
      )}
    </span>
  );

  const lastFilledIndex = args.reduce((last, value, i) => (value.trim() !== '' ? i : last), -1);
  const omissionResolvable = overloadInputCounts.includes(lastFilledIndex + 1);
  const isOmittable = (index: number) => omissionResolvable && index > lastFilledIndex;

  return (
    <Collapsible title={headerTitle} defaultExpanded={defaultExpanded} badge={badge}>
      <form onSubmit={handleSubmit}>
        {func.inputs.map((input, index) => (
          <div key={index} className={inputGroupStyles}>
            <label className={labelStyles}>
              {input.name} ({input.type})
              <input
                type="text"
                value={args[index]}
                onChange={e => {
                  const newArgs = [...args];
                  newArgs[index] = e.target.value;
                  setArgs(newArgs);
                  if (argErrors[index]) {
                    const newErrors = [...argErrors];
                    newErrors[index] = '';
                    setArgErrors(newErrors);
                  }
                }}
                placeholder={
                  isOmittable(index)
                    ? t('contractInteract.form.optionalPlaceholder')
                    : t('contractInteract.form.enterType', { type: input.type })
                }
                className={inputStyles}
              />
            </label>
            {argErrors[index] && <div className={fieldErrorStyles}>{argErrors[index]}</div>}
          </div>
        ))}

        {func.interactionType === 'write' && (
          <>
            {func.stateMutability === 'payable' && (
              <div className={inputGroupStyles}>
                <label className={labelStyles}>
                  {t('contractInteract.form.valueLabel', { symbol: nativeSymbol })}
                  <input
                    type="text"
                    value={value}
                    onChange={e => {
                      setValue(e.target.value);
                      setValueError('');
                    }}
                    placeholder="0"
                    className={inputStyles}
                  />
                </label>
                {valueWei && (
                  <div className={weiHintStyles}>
                    {t('contractInteract.form.weiHint', { wei: valueWei })}
                  </div>
                )}
                {valueError && <div className={fieldErrorStyles}>{valueError}</div>}
              </div>
            )}

            <div className={inputGroupStyles}>
              <label className={labelStyles}>
                {t('contractInteract.form.fromLabel')}
                <input
                  type="text"
                  value={from}
                  onChange={e => {
                    setFrom(e.target.value);
                    setFromError('');
                  }}
                  placeholder="0x..."
                  className={inputStyles}
                />
              </label>
              {fromError && <div className={fieldErrorStyles}>{fromError}</div>}
            </div>

            <div className={inputGroupStyles}>
              <Collapsible title={t('contractInteract.form.stateOverrides')}>
                <label className={labelStyles}>
                  {t('contractInteract.form.overrideMap')}
                  <textarea
                    value={stateOverrideText}
                    onChange={e => {
                      setStateOverrideText(e.target.value);
                      if (stateOverrideErrors.length > 0) {
                        setStateOverrideErrors([]);
                      }
                    }}
                    placeholder='{"0x0000000000000000000000000000000000000000":{"balance":"0x1"}}'
                    spellCheck={false}
                    className={stateOverrideTextareaStyles}
                  />
                </label>
                {stateOverrideErrors.length > 0 && (
                  <div role="alert" className={fieldErrorStyles}>
                    {stateOverrideErrors.map(message => (
                      <div key={message}>{message}</div>
                    ))}
                  </div>
                )}
                <div className={stateOverrideNoteStyles}>
                  {t('contractInteract.form.stateOverrideNote')}
                </div>
              </Collapsible>
            </div>
          </>
        )}

        {func.guessed && func.interactionType === 'write' && (
          <div
            role="status"
            className={cx(noticeBoxWarn, guessedWriteWarningStyles)}
            data-testid="guessed-write-warning"
          >
            {t('contractInteract.form.guessedWriteWarning')}
          </div>
        )}

        <div className={formFooterStyles}>
          <button
            type="submit"
            disabled={isLoading}
            className={func.interactionType === 'read' ? buttonReadStyles : buttonWriteStyles}
          >
            {isLoading
              ? t('common.loading')
              : func.interactionType === 'read'
                ? t('contractInteract.form.query')
                : t('contractInteract.form.simulate')}
          </button>

          {showsWalletSend && (
            <button
              type="button"
              className={buttonSendStyles}
              disabled={!encodedCall.ok || walletSend.phase === 'sending'}
              onClick={() => void handleSendWithWallet()}
              title={
                encodedCall.ok
                  ? t('contractInteract.form.walletSendTitle')
                  : encodedCall.reason
              }
            >
              {walletSend.phase === 'sending'
                ? t('contractInteract.form.sending')
                : t('contractInteract.form.sendWithWallet')}
            </button>
          )}

          {showsDevSend && (
            <>
              <select
                className={devSelectStyles}
                data-testid="dev-send-account"
                aria-label={t('contractInteract.form.devAccountAria')}
                value={devSendFrom}
                onChange={e => setDevSendAccount(e.target.value)}
              >
                {devSendAccounts.map(address => (
                  <option key={address} value={address}>
                    {formatAddress(address, 6)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={buttonSendStyles}
                data-testid="dev-send-button"
                disabled={!encodedCall.ok || devSend.phase === 'sending'}
                onClick={() => void handleSendViaNode()}
                title={
                  encodedCall.ok
                    ? t('contractInteract.form.devSendTitle')
                    : encodedCall.reason
                }
              >
                {devSend.phase === 'sending'
                  ? t('contractInteract.form.sending')
                  : t('contractInteract.form.sendViaNode')}
              </button>
            </>
          )}

          <button
            type="button"
            className={copyButtonStyles}
            disabled={!castCommand.ok}
            onClick={() => void handleCopy('cast', castCommand.ok ? castCommand.command : '')}
            title={
              castCommand.ok
                ? t('contractInteract.form.castTitle')
                : castCommand.reason
            }
          >
            {copyLabel('cast', t('contractInteract.form.copyCast'))}
          </button>
          <button
            type="button"
            className={copyButtonStyles}
            disabled={!castCommand.ok}
            onClick={() => void handleCopy('calldata', castCommand.ok ? castCommand.calldata : '')}
            title={
              castCommand.ok
                ? t('contractInteract.form.calldataTitle')
                : castCommand.reason
            }
          >
            {copyLabel('calldata', t('contractInteract.form.copyCalldata'))}
          </button>
          <button
            type="button"
            className={copyButtonStyles}
            disabled={!viemScript.ok}
            onClick={() => void handleCopy('viem', viemScript.ok ? viemScript.script : '')}
            title={
              viemScript.ok
                ? t('contractInteract.form.viemTitle')
                : viemScript.reason
            }
          >
            {copyLabel('viem', t('contractInteract.form.copyViem'))}
          </button>
        </div>

        {showsWalletSend && (
          <div className={walletNoteStyles}>{t('contractInteract.form.walletNote')}</div>
        )}

        {showsDevSend && (
          <div className={walletNoteStyles} data-testid="dev-send-hint">
            {t('contractInteract.form.devNote')}
          </div>
        )}

        {walletSwitchNote && (
          <div role="status" className={walletQuietStyles}>
            {walletSwitchNote}
          </div>
        )}

        {walletSend.phase === 'rejected' && (
          <div role="status" className={walletQuietStyles}>
            {t('contractInteract.form.walletRejectedNote')}
          </div>
        )}

        {walletSend.phase === 'sent' && (
          <div className={cx(noticeBoxOk, resultSuccessStyles)}>
            <div className={resultTitleStyles}>{t('contractInteract.form.sentBroadcast')}</div>
            <div className={resultContentStyles}>
              <CopyableHash
                value={walletSend.txHash}
                href={`/chain/${chainId}/tx/${walletSend.txHash}`}
              />
            </div>
          </div>
        )}

        {walletSend.phase === 'error' && (
          <div className={cx(noticeBoxError, functionErrorStyles)}>
            <div className={functionErrorTitleStyles}>
              {t('contractInteract.form.walletSendError')}
            </div>
            <div className={functionErrorContentStyles}>{walletSend.message}</div>
          </div>
        )}

        {devSend.phase === 'sent' && (
          <div className={cx(noticeBoxOk, resultSuccessStyles)} data-testid="dev-send-result">
            <div className={resultTitleStyles}>{t('contractInteract.form.sentViaNode')}</div>
            <div className={resultContentStyles}>
              <CopyableHash
                value={devSend.txHash}
                href={`/chain/${chainId}/tx/${devSend.txHash}`}
              />
            </div>
          </div>
        )}

        {devSend.phase === 'error' && (
          <div
            role="alert"
            className={cx(noticeBoxError, functionErrorStyles)}
            data-testid="dev-send-error"
          >
            <div className={functionErrorTitleStyles}>
              {t('contractInteract.form.devSendError')}
            </div>
            <div className={functionErrorContentStyles}>{devSend.message}</div>
          </div>
        )}

        {result !== undefined && (
          <div className={cx(noticeBoxOk, resultSuccessStyles)}>
            <div className={resultTitleStyles}>
              {t('contractInteract.form.result')}
              {func.interactionType === 'write' && (
                <span className={simulatedTagStyles}>
                  {t('contractInteract.form.simulatedTag')}
                </span>
              )}
            </div>
            <div className={resultContentStyles}>
              {typeof result === 'object'
                ? formatResultWithLinks(result, {
                    chainId,
                    outputs: func.outputs,
                  })
                : String(result)}
            </div>
            {func.guessed && (
              <div className={walletNoteStyles} data-testid="guessed-raw-result-note">
                {t('contractInteract.form.guessedRawNote')}
              </div>
            )}
          </div>
        )}

        {error && (
          <div className={cx(noticeBoxError, functionErrorStyles)}>
            <div className={functionErrorTitleStyles}>{t('contractInteract.form.error')}</div>
            <div className={functionErrorContentStyles}>{error}</div>
          </div>
        )}
      </form>
    </Collapsible>
  );
}
