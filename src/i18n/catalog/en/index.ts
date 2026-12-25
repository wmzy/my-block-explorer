import type { ParamsFor } from '../types';
import { address } from './address';
import { addressActivity } from './addressActivity';
import { addressScan } from './addressScan';
import { backendOffline } from './backendOffline';
import { blocks } from './blocks';
import { chainReset } from './chainReset';
import { common } from './common';
import { contract } from './contract';
import { contractEvents } from './contractEvents';
import { contractInteract } from './contractInteract';
import { contractStorage } from './contractStorage';
import { contractVerify } from './contractVerify';
import { coverage } from './coverage';
import { errors } from './errors';
import { home } from './home';
import { nav } from './nav';
import { notFound } from './notFound';
import { palette } from './palette';
import { routerError } from './routerError';
import { rpcConfig } from './rpcConfig';
import { search } from './search';
import { settings } from './settings';
import { setup } from './setup';
import { shell } from './shell';
import { toast } from './toast';
import { transactions } from './transactions';
import { txCards } from './txCards';
import { ui } from './ui';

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
  ...shell,
  ...home,
  ...blocks,
  ...transactions,
  ...txCards,
  ...rpcConfig,
  ...palette,
  ...search,
  ...ui,
  ...address,
  ...addressActivity,
  ...addressScan,
  ...contract,
  ...contractInteract,
  ...contractVerify,
  ...contractEvents,
  ...contractStorage,
} as const;

export type EnMessages = typeof enMessages;
export type MessageKey = keyof EnMessages;
export type MessageParams<K extends MessageKey> = ParamsFor<EnMessages[K]>;

export {
  address,
  addressActivity,
  addressScan,
  backendOffline,
  blocks,
  chainReset,
  common,
  contract,
  contractEvents,
  contractInteract,
  contractStorage,
  contractVerify,
  coverage,
  errors,
  home,
  nav,
  notFound,
  palette,
  routerError,
  rpcConfig,
  search,
  settings,
  setup,
  shell,
  toast,
  transactions,
  txCards,
  ui,
};
