import { css } from '@linaria/core';

// Theme cycle control (Light → Dark → System). Icon-only at the RPC
// button's height so the two read as one row of controls; the accessible
// name carries the words the glyph cannot.
export const themeToggle = css`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  flex-shrink: 0;
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  cursor: pointer;
  color: var(--haze-color-text-secondary);

  &:hover {
    border-color: var(--haze-color-border-hover);
    color: var(--haze-color-text);
  }
`;

export const themeToggleIcon = css`
  width: 16px;
  height: 16px;
  display: block;
`;

// Command-palette trigger: shows the shortcut as a keycap label (⌘K /
// Ctrl+K) in the theme toggle's 40px-tall control family. Hidden below
// 768px with the palette itself — the Tools page is the touch fallback,
// so the trigger must not promise a dialog touch users cannot get.
export const paletteTrigger = css`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 40px;
  height: 40px;
  padding: 0 var(--haze-space-2);
  flex-shrink: 0;
  background: var(--haze-color-bg);
  border: 1px solid var(--haze-color-border);
  border-radius: var(--haze-radius-md);
  cursor: pointer;
  color: var(--haze-color-text-secondary);
  font-weight: var(--haze-weight-medium);
  letter-spacing: 0.02em;
  white-space: nowrap;

  &:hover {
    border-color: var(--haze-color-border-hover);
    color: var(--haze-color-text);
  }

  @media (max-width: 767px) {
    display: none;
  }
`;

export const paletteTriggerKey = css`
  line-height: 1;
  display: block;
`;

// Backend version chip: muted, informational only — never competes with
// the controls beside it; the title carries the base URL (and the honest
// offline reading when nothing was discovered).
export const versionChip = css`
  color: var(--haze-color-text-muted);
  white-space: nowrap;
  cursor: help;
`;
