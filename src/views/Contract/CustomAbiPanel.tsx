import { useEffect, useRef, useState } from 'react';
import { css, cx } from '@linaria/core';
import type { Abi, AbiEvent, AbiFunction, AbiParameter } from 'viem';
import { badgeWarn, cardStyles } from './styles';
import type { ContractABI } from './types';
import { useCopyFeedback } from '@/util/useCopyFeedback';
import { errorMessage } from '@/util/errorHandler';

export function parseAbiString(abiString: string, verificationStatus: string): ContractABI | null {
  try {
    const abi = JSON.parse(abiString) as Abi;
    const functions = abi.filter((item): item is AbiFunction => item.type === 'function');
    const events = abi.filter((item): item is AbiEvent => item.type === 'event');
    const errors = abi.filter(
      (item): item is { type: 'error'; name: string; inputs: AbiParameter[] } =>
        item.type === 'error',
    );
    return {
      abi: abiString,
      functions: functions.map(f => ({
        name: f.name,
        type: f.type,
        inputs: (f.inputs ?? []).map(input => ({
          name: input.name ?? '',
          type: input.type,
          internalType: input.internalType,
        })),
        outputs: (f.outputs ?? []).map(output => ({
          name: output.name ?? '',
          type: output.type,
          internalType: output.internalType,
        })),
        stateMutability: f.stateMutability ?? 'nonpayable',
        signature: `${f.name}(${(f.inputs ?? []).map(input => input.type).join(', ')})`,
      })),
      events: events.map(e => ({
        name: e.name,
        inputs: (e.inputs ?? []).map(input => ({
          name: input.name ?? '',
          type: input.type,
          internalType: input.internalType,
        })),
        signature: `${e.name}(${(e.inputs ?? []).map(input => input.type).join(', ')})`,
      })),
      errors,
      verificationStatus,
    };
  } catch {
    return null;
  }
}

type AbiValidation =
  { ok: true; entries: number; ignored: number } | { ok: false; message: string };

const ABI_SHAPE_ERROR = 'ABI must be a JSON array of entries with a string "type" field';

const NON_CALLABLE_TYPES = new Set(['constructor', 'fallback', 'receive']);

function isAbiEntry(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>).type === 'string'
  );
}

function validateAbiJson(raw: string): AbiValidation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      message: `Not valid JSON: ${errorMessage(err)}`,
    };
  }
  if (!Array.isArray(parsed) || !parsed.every(isAbiEntry)) {
    return { ok: false, message: ABI_SHAPE_ERROR };
  }
  return {
    ok: true,
    entries: parsed.length,
    ignored: parsed.filter(
      entry => typeof entry.type === 'string' && NON_CALLABLE_TYPES.has(entry.type),
    ).length,
  };
}

const panelStyles = css`
  &.active {
    border-color: var(--haze-color-warning);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--haze-color-warning) 30%, transparent);
  }
`;

const panelNoteStyles = css`
  font-size: 13px;
  color: var(--haze-color-warning);
  margin: 0 0 12px 0;
`;

const textareaStyles = css`
  box-sizing: border-box;
  width: 100%;
  min-height: 120px;
  padding: 10px;
  font-family:
    'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace;
  font-size: 13px;
  border: 1px solid var(--haze-color-border);
  background: var(--haze-color-bg);
  color: var(--haze-color-text);
  border-radius: 6px;
  resize: vertical;

  &:focus {
    outline: none;
    border-color: var(--haze-color-warning);
    box-shadow: 0 0 0 2px var(--haze-color-focus-ring);
  }
`;

const actionsStyles = css`
  display: flex;
  gap: 8px;
  margin-top: 12px;
  flex-wrap: wrap;
`;

const actionButtonStyles = css`
  padding: 6px 14px;
  font-size: 13px;
  border: 1px solid var(--haze-color-border);
  border-radius: 4px;
  background: var(--haze-color-bg-subtle);
  color: var(--haze-color-text-secondary);
  cursor: pointer;

  &:hover {
    background: var(--haze-color-bg-muted);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }

  &.primary {
    background: var(--haze-color-warning);
    border-color: var(--haze-color-warning-hover);
    color: var(--haze-color-text-inverse);
    font-weight: 500;

    &:hover {
      background: var(--haze-color-warning-hover);
      border-color: var(--haze-color-warning-active);
    }
  }
`;

const feedbackStyles = css`
  margin-top: 12px;
  padding: 8px 12px;
  border-radius: 4px;
  font-size: 13px;

  &.error {
    background: var(--haze-color-danger-subtle);
    color: var(--haze-color-danger);
  }

  &.ok {
    background: var(--haze-color-warning-subtle);
    color: var(--haze-color-warning);
  }
`;

const activeChipStyles = css`
  display: inline-block;
  padding: 2px 10px;
  border-radius: 10px;
  font-size: 12px;
  font-weight: 600;
`;

const panelHeaderStyles = css`
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;

  h2 {
    margin: 0;
  }
`;

export function CustomAbiPanel({
  storedRaw,
  onApply,
  onClear,
  focusSignal = 0,
  unlockReason = 'no-server-abi',
}: {
  storedRaw: string;
  onApply: (raw: string) => void;
  onClear: () => void;
  focusSignal?: number;
  unlockReason?: 'no-server-abi' | 'impl-unverified';
}) {
  const [draft, setDraft] = useState(storedRaw);
  const [validation, setValidation] = useState<AbiValidation | null>(null);
  const { state: copyState, copy } = useCopyFeedback();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const trimmed = draft.trim();
  const active = storedRaw.trim() !== '';

  useEffect(() => {
    if (focusSignal > 0) {
      textareaRef.current?.focus();
      textareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [focusSignal]);

  useEffect(() => {
    setDraft(storedRaw);
    if (storedRaw !== draft.trim()) setValidation(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only external stored-raw changes resync the editor
  }, [storedRaw]);

  const handleApply = () => {
    const result = validateAbiJson(trimmed);
    setValidation(result);
    if (result.ok) onApply(trimmed);
  };

  const handleClear = () => {
    onClear();
    setDraft('');
    setValidation(null);
  };

  const copySource = active ? storedRaw : trimmed;

  const handleCopy = () => void copy(copySource);

  return (
    <div className={`${cardStyles} ${panelStyles}${active ? ' active' : ''}`}>
      <div className={panelHeaderStyles}>
        <h2>Use custom ABI</h2>
        {active && <span className={cx(badgeWarn, activeChipStyles)}>Active</span>}
      </div>
      {unlockReason === 'impl-unverified' ? (
        <p className={panelNoteStyles}>
          The implementation contract is not verified, so its ABI is not available from verification
          services. Paste the implementation's ABI here to unlock the ABI, Events and Interact
          views, or switch to the Proxy view to use the proxy's own ABI. Pasting an ABI does not
          verify the contract and is not shared with other users.
        </p>
      ) : (
        <p className={panelNoteStyles}>
          No ABI is available for this contract from verification services. Paste a contract ABI (a
          JSON array) to unlock the ABI, Events and Interact views. It is saved in this browser for
          this chain and address and persists across sessions. Pasting an ABI does not verify the
          contract and is not shared with other users.
        </p>
      )}
      <textarea
        ref={textareaRef}
        className={textareaStyles}
        aria-label="Custom ABI JSON"
        placeholder='[{"type":"function","name":"transfer","inputs":[],"outputs":[]}]'
        spellCheck={false}
        value={draft}
        onChange={e => setDraft(e.target.value)}
      />
      <div className={actionsStyles}>
        <button
          type="button"
          className={actionButtonStyles}
          onClick={() => setValidation(validateAbiJson(trimmed))}
          disabled={!trimmed}
        >
          Validate
        </button>
        <button
          type="button"
          className={`${actionButtonStyles} primary`}
          onClick={handleApply}
          disabled={!trimmed}
        >
          Apply
        </button>
        <button
          type="button"
          className={actionButtonStyles}
          onClick={handleClear}
          disabled={!storedRaw && !trimmed}
        >
          Clear
        </button>
        <button
          type="button"
          className={actionButtonStyles}
          onClick={handleCopy}
          disabled={!copySource}
        >
          {copyState === 'ok' ? 'Copied!' : copyState === 'fail' ? 'Copy failed' : 'Copy ABI'}
        </button>
      </div>
      {validation && !validation.ok && (
        <div role="alert" className={`${feedbackStyles} error`}>
          {validation.message}
        </div>
      )}
      {validation?.ok && (
        <div className={`${feedbackStyles} ok`}>
          Valid ABI: {validation.entries} {validation.entries === 1 ? 'entry' : 'entries'}
          {validation.ignored > 0 &&
            ` (${validation.ignored} constructor/fallback/receive ${
              validation.ignored === 1 ? 'entry' : 'entries'
            } ignored)`}
        </div>
      )}
    </div>
  );
}
