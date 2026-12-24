import type { MessageKey } from '../en';
import { backendOffline } from './backendOffline';
import { chainReset } from './chainReset';
import { common } from './common';
import { coverage } from './coverage';
import { errors } from './errors';
import { nav } from './nav';
import { notFound } from './notFound';
import { routerError } from './routerError';
import { settings } from './settings';
import { setup } from './setup';
import { toast } from './toast';

// Typed against the English key union: a missing key fails at compile time, and
// the i18nCatalog test additionally rejects extra keys / placeholder drift.
export const zhCNMessages: Record<MessageKey, string> = {
  ...common,
  ...nav,
  ...settings,
  ...coverage,
  ...errors,
  ...notFound,
  ...routerError,
  ...backendOffline,
  ...setup,
  ...chainReset,
  ...toast,
};
