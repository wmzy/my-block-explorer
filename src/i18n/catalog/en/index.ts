import type { ParamsFor } from '../types';
import { nav } from './nav';
import { settings } from './settings';

// The English catalog is the source of truth: message keys and placeholder params
// are derived from it, and the zh-CN catalog must cover every key.
export const enMessages = {
  ...nav,
  ...settings,
} as const;

export type EnMessages = typeof enMessages;
export type MessageKey = keyof EnMessages;
export type MessageParams<K extends MessageKey> = ParamsFor<EnMessages[K]>;

export { nav, settings };
