import type { ParamsFor } from '../types';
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

// The English catalog is the source of truth: message keys and placeholder params
// are derived from it, and the zh-CN catalog must cover every key.
export const enMessages = {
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
} as const;

export type EnMessages = typeof enMessages;
export type MessageKey = keyof EnMessages;
export type MessageParams<K extends MessageKey> = ParamsFor<EnMessages[K]>;

export {
  backendOffline,
  chainReset,
  common,
  coverage,
  errors,
  nav,
  notFound,
  routerError,
  settings,
  setup,
  toast,
};
