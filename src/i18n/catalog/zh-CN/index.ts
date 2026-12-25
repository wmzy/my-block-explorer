import type { MessageKey } from '../en';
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
};
