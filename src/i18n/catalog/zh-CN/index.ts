import type { MessageKey } from '../en';
import { nav } from './nav';
import { settings } from './settings';

// Typed against the English key union: a missing key fails at compile time, and
// the i18nCatalog test additionally rejects extra keys / placeholder drift.
export const zhCNMessages: Record<MessageKey, string> = {
  ...nav,
  ...settings,
};
