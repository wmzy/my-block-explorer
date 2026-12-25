import type { ParamsFor } from '../types';
import { abiRisk } from './abiRisk';
import { address } from './address';
import { addressActivity } from './addressActivity';
import { addressScan } from './addressScan';
import { adminConsole } from './adminConsole';
import { backup } from './backup';
import { backendOffline } from './backendOffline';
import { blocks } from './blocks';
import { broadcast } from './broadcast';
import { chainReset } from './chainReset';
import { charts } from './charts';
import { common } from './common';
import { contract } from './contract';
import { contractEvents } from './contractEvents';
import { contractInteract } from './contractInteract';
import { contractStorage } from './contractStorage';
import { contractVerify } from './contractVerify';
import { contractsList } from './contractsList';
import { coverage } from './coverage';
import { dev } from './dev';
import { errors } from './errors';
import { help } from './help';
import { home } from './home';
import { meta } from './meta';
import { nav } from './nav';
import { notFound } from './notFound';
import { ops } from './ops';
import { palette } from './palette';
import { routerError } from './routerError';
import { rpcConfig } from './rpcConfig';
import { search } from './search';
import { settings } from './settings';
import { setup } from './setup';
import { shell } from './shell';
import { signatures } from './signatures';
import { sql } from './sql';
import { time } from './time';
import { toast } from './toast';
import { tokens } from './tokens';
import { tools } from './tools';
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
  ...tokens,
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
  ...contractsList,
  ...charts,
  ...broadcast,
  ...dev,
  ...tools,
  ...sql,
  ...signatures,
  ...adminConsole,
  ...ops,
  ...help,
  ...time,
  ...meta,
  ...abiRisk,
  ...backup,
} as const;

export type EnMessages = typeof enMessages;
export type MessageKey = keyof EnMessages;
export type MessageParams<K extends MessageKey> = ParamsFor<EnMessages[K]>;

export {
  abiRisk,
  address,
  addressActivity,
  addressScan,
  adminConsole,
  backup,
  backendOffline,
  blocks,
  broadcast,
  chainReset,
  charts,
  common,
  contract,
  contractEvents,
  contractInteract,
  contractStorage,
  contractVerify,
  contractsList,
  coverage,
  dev,
  errors,
  help,
  home,
  meta,
  nav,
  notFound,
  ops,
  palette,
  routerError,
  rpcConfig,
  search,
  settings,
  setup,
  shell,
  signatures,
  sql,
  time,
  toast,
  tokens,
  tools,
  transactions,
  txCards,
  ui,
};
