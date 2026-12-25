import { css } from '@linaria/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { concat, hexToString, pad, slice, type Hex } from 'viem';
import type { StorageType } from '@/types/storage';
import { useSlotValue } from '@/services/storageValues';
import { t, useLocale } from '@/i18n';
import {
  decodeBytesWord,
  formatInplaceWordValue,
  slotAdd,
  type BytesWordLayout,
} from '@/util/storageSlots';

const DISPLAY_CHAR_LIMIT = 512;
const LONG_WINDOW_BYTES = 2048;

const ZERO_WORD: Hex = `0x${'0'.repeat(64)}`;

const valueStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text);
  word-break: break-all;
  min-width: 0;
`;

const mutedStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-text-secondary);
`;

const errorStyle = css`
  font-family: var(--haze-font-mono);
  font-size: var(--haze-text-sm);
  color: var(--haze-color-danger);
`;

const linkButtonStyle = css`
  padding: 0 var(--haze-space-1);
  margin-left: var(--haze-space-1);
  font-size: var(--haze-text-xs);
  color: var(--haze-color-primary);
  background: transparent;
  border: none;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
`;

type StorageLeafValueProps = {
  slot: Hex;
  offset: number;
  type: StorageType | null;
};

export function StorageLeafValue({ slot, offset, type }: StorageLeafValueProps) {
  useLocale();
  const state = useSlotValue(slot);

  if (state.status === 'idle') return <span className={mutedStyle}>-</span>;
  if (state.status === 'loading') return <span className={mutedStyle}>…</span>;
  if (state.status === 'error') {
    return (
      <span className={errorStyle} title={state.error ?? undefined}>
        {t('contractStorage.leaf.error')}
      </span>
    );
  }
  if (state.value === null) {
    return (
      <span className={mutedStyle} title={t('contractStorage.leaf.emptyWordTitle')}>
        0x000…0
      </span>
    );
  }
  if (type === null) {
    return <span className={valueStyle}>{state.value}</span>;
  }
  if (type.encoding === 'bytes') {
    return <BytesValue word={state.value} slot={slot} label={type.label} />;
  }
  return <PrimitiveValue word={state.value} offset={offset} label={type.label} />;
}

function PrimitiveValue({ word, offset, label }: { word: Hex; offset: number; label: string }) {
  const display = formatInplaceWordValue(word, offset, label) ?? word;
  return <span className={valueStyle}>{display}</span>;
}

function BytesValue({ word, slot, label }: { word: Hex; slot: Hex; label: string }) {
  let layout: BytesWordLayout;
  try {
    layout = decodeBytesWord(pad(word, { size: 32 }), slot);
  } catch {
    return <span className={valueStyle}>{word}</span>;
  }
  if (layout.kind === 'short') {
    const length = Number(layout.length);
    const data = slice(pad(word, { size: 32 }), 0, length);
    return <TruncatedValue text={label === 'string' ? tryHexToString(data) : data} />;
  }
  return <LongBytesValue layout={layout} label={label} />;
}

function tryHexToString(data: Hex): string {
  try {
    return hexToString(data);
  } catch {
    return data;
  }
}

function LongBytesValue({
  layout,
  label,
}: {
  layout: Extract<BytesWordLayout, { kind: 'long' }>;
  label: string;
}) {
  const windowBytes =
    layout.length > BigInt(LONG_WINDOW_BYTES) ? BigInt(LONG_WINDOW_BYTES) : layout.length;
  const slotCount = Number((windowBytes + 31n) / 32n);
  const slots = useMemo(
    () => Array.from({ length: slotCount }, (_, i) => slotAdd(layout.dataSlot, BigInt(i))),
    [layout.dataSlot, slotCount],
  );

  const seenRef = useRef(new Map<Hex, Hex | 'error'>());
  const [words, setWords] = useState<Hex[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    seenRef.current = new Map();
    setWords(null);
    setFailed(false);
  }, [layout.dataSlot, slotCount]);

  const onSettled = useCallback(
    (probeSlot: Hex, settled: Hex | null | 'error') => {
      seenRef.current.set(probeSlot, settled ?? ZERO_WORD);
      if (seenRef.current.size < slots.length) return;
      if ([...seenRef.current.values()].includes('error')) {
        setFailed(true);
        return;
      }
      const resolved = slots.map(s => {
        const seen = seenRef.current.get(s);
        return seen !== undefined && seen !== 'error' ? seen : ZERO_WORD;
      });
      setWords(resolved);
    },
    [slots],
  );

  return (
    <span className={valueStyle}>
      <SlotWordProbes slots={slots} onSettled={onSettled} />
      {failed ? (
        <span className={errorStyle}>{t('contractStorage.leaf.readFailed')}</span>
      ) : words === null ? (
        <span className={mutedStyle}>…</span>
      ) : (
        <TruncatedValue
          text={assembleBytes(words, windowBytes, label)}
          note={
            layout.length > windowBytes
              ? t('contractStorage.leaf.firstBytes', {
                  window: LONG_WINDOW_BYTES,
                  total: String(layout.length),
                })
              : undefined
          }
        />
      )}
    </span>
  );
}

function assembleBytes(words: Hex[], length: bigint, label: string): string {
  const data = slice(concat(words), 0, Number(length));
  return label === 'string' ? tryHexToString(data) : data;
}

function SlotWordProbes({
  slots,
  onSettled,
}: {
  slots: Hex[];
  onSettled: (slot: Hex, settled: Hex | null | 'error') => void;
}) {
  return (
    <>
      {slots.map(probeSlot => (
        <SlotWordProbe key={probeSlot} slot={probeSlot} onSettled={onSettled} />
      ))}
    </>
  );
}

function SlotWordProbe({
  slot,
  onSettled,
}: {
  slot: Hex;
  onSettled: (slot: Hex, settled: Hex | null | 'error') => void;
}) {
  const state = useSlotValue(slot);
  useEffect(() => {
    if (state.status === 'ok') onSettled(slot, state.value);
    else if (state.status === 'error') onSettled(slot, 'error');
  }, [state.status, state.value, state.error, slot, onSettled]);
  return null;
}

function TruncatedValue({ text, note }: { text: string; note?: string }) {
  useLocale();
  const [showAll, setShowAll] = useState(false);
  const overLimit = text.length > DISPLAY_CHAR_LIMIT;
  return (
    <>
      {overLimit && !showAll ? `${text.slice(0, DISPLAY_CHAR_LIMIT)}…` : text}
      {note !== undefined && <span className={mutedStyle}> {note}</span>}
      {overLimit && (
        <button type="button" className={linkButtonStyle} onClick={() => setShowAll(v => !v)}>
          {showAll
            ? t('contractStorage.leaf.showLess')
            : t('contractStorage.leaf.showAll')}
        </button>
      )}
    </>
  );
}
