import type { MessageKey } from '../en';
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
};
