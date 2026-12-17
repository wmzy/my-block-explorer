import { css, cx } from '@linaria/core';
import { copyButtonBase } from '@/components/ui/CopyButton';
import { monoStyle } from '@/components/ui/DataTable';

export const rawLogToggleCell = css`
  width: 40px;
  padding: 12px 4px;
  text-align: center;
`;

// Native button: keyboard operable out of the box (Enter/Space), and
// aria-expanded carries the disclosure state.
export const rawLogToggleButton = css`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: var(--haze-radius-sm);
  background: transparent;
  color: var(--haze-color-text-secondary);
  cursor: pointer;

  &:hover {
    background: var(--haze-color-bg-muted);
    color: var(--haze-color-text);
  }

  &:focus-visible {
    outline: 2px solid var(--haze-color-primary);
    outline-offset: 1px;
  }
`;

export const rawLogChevron = css`
  width: 14px;
  height: 14px;
  transform: rotate(-90deg);
  transition: transform 0.15s ease;
`;

export const rawLogChevronExpanded = css`
  transform: rotate(0deg);
`;

export const rawLogRowCell = css`
  padding: 12px 16px;
  background: var(--haze-color-bg-subtle);
  border-bottom: 1px solid var(--haze-color-border);
`;

export const rawLogDisclosure = css`
  display: flex;
  flex-direction: column;
  gap: var(--haze-space-3);
  min-width: 0;
`;

export const rawLogMetaRow = cx(
  monoStyle,
  css`
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 20px;
  `,
);

export const rawLogMetaItem = css`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
`;

export const rawLogMetaLabel = css`
  color: var(--haze-color-text-muted);
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
`;

export const rawLogLink = css`
  color: var(--haze-color-primary);
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

export const rawLogHexValue = cx(
  monoStyle,
  css`
    color: var(--haze-color-text);
    word-break: break-all;
  `,
);

// Muted placeholder for a raw field the stored row does not carry — a
// stated absence, never a fabricated value.
export const notStoredValue = css`
  color: var(--haze-color-text-muted);
  font-style: italic;
`;

export const rawLogSectionLabel = css`
  font-size: 11px;
  color: var(--haze-color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
`;

export const rawLogTopicRow = css`
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
`;

export const rawLogTopicLabel = cx(
  monoStyle,
  css`
    color: var(--haze-color-text-muted);
    flex-shrink: 0;
    min-width: 48px;
  `,
);

// Chip chrome shared by both topic0 markers (resolved name / lookup link).
export const rawLogChipBase = css`
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 500;
  color: var(--haze-color-primary);
  border: 1px solid var(--haze-color-border);
  flex-shrink: 0;
`;

// Resolved event name chip next to topic0 when the row decoded successfully.
export const rawLogChip = cx(
  rawLogChipBase,
  css`
    font-family: inherit;
    background: var(--haze-color-bg-muted);
  `,
);

// Unknown topic0: link out to the signature lookup page instead of a chip.
export const rawLogLookupChip = cx(
  rawLogChipBase,
  css`
    text-decoration: none;
    background: var(--haze-color-bg);

    &:hover {
      background: var(--haze-color-bg-muted);
      text-decoration: underline;
    }
  `,
);

export const rawLogDataRow = css`
  display: flex;
  align-items: flex-start;
  gap: var(--haze-space-3);
  min-width: 0;
`;

// Scrollable mono pre (RawJson preStyle pattern): the unbroken data hex
// scrolls inside the box instead of stretching the table sideways.
export const rawLogPre = cx(
  monoStyle,
  css`
    margin: 0;
    flex: 1 1 auto;
    min-width: 0;
    max-width: 640px;
    max-height: 200px;
    overflow: auto;
    border: 1px solid var(--haze-color-border);
    border-radius: var(--haze-radius-sm);
    background: var(--haze-color-bg);
    padding: var(--haze-space-2) var(--haze-space-3);
    line-height: var(--haze-leading-relaxed);
    white-space: pre;
  `,
);

// Shared copy-button chrome plus this table's deltas (12px text, no
// shrink inside the meta rows).
export const rawLogCopyButton = cx(
  copyButtonBase,
  css`
    font-size: 12px;
    flex-shrink: 0;
  `,
);

// Honest degrade: the row predates raw-log storage (or was supplied without
// raw fields) — a stated absence, never an error state.
export const rawLogNote = css`
  margin: 0;
  font-size: 13px;
  color: var(--haze-color-text-muted);
  font-style: italic;
`;
